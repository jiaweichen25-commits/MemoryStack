/*
 * La cartella di backup sul telefono o su una chiavetta (spec Backup §7.2): file indicati con un percorso, «nome» o «cartella/nome», al posto degli
 * indirizzi di Android. Android, se un nome è occupato, ne sceglie un altro da solo e rovina l'estensione: qui ogni nome si ricontrolla dopo.
 * La usa solo BackupFolderPlugin, da un thread solo.
 */
package com.memorystack.app;

import android.content.ContentResolver;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.system.ErrnoException;
import android.system.Os;
import android.system.StructStatVfs;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

final class FolderTree {

    static final String NAME = "MemoryStack";
    private static final String INDEX = NAME + ".json";
    /** Quanto è lungo l'id che l'app scrive in .nomedia; quello delle altre app è vuoto. */
    private static final int MARK_BYTES = 36;
    /** Le cartelle che ogni telefono ha già: sono di tutte le app, anche quando sono vuote. */
    private static final Set<String> SHARED = new HashSet<>(Arrays.asList(
        "alarms", "android", "audiobooks", "dcim", "documents", "download", "movies", "music", "notifications", "pictures", "podcasts", "recordings", "ringtones"));
    private static final String BINARY = "application/octet-stream";
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED,
    };

    /** Un file o una cartella, com'è adesso. */
    static final class Entry {

        final String id;
        final String path;
        final boolean isDir;
        final long size;
        final long modified;

        Entry(String id, String path, boolean isDir, long size, long modified) {
            this.id = id;
            this.path = path;
            this.isDir = isDir;
            this.size = size;
            this.modified = modified;
        }
    }

    private final ContentResolver resolver;
    /** L'indirizzo della cartella scelta dall'utente: è quello che ha il permesso. */
    final Uri tree;
    /** Il nome della cartella scelta, da mostrare. */
    final String name;
    /** Vero se MemoryStack sta dentro quella scelta. */
    final boolean inside;
    /** L'id della cartella MemoryStack; null se non c'è ancora. */
    String base;
    /** Vero per la cartella dell'app, che ha un permesso duraturo; falso per una appena scelta. */
    boolean inUse;
    /** Quello che c'è, per percorso; null finché non si guarda. */
    private Map<String, Entry> entries;

    FolderTree(ContentResolver resolver, Uri tree, String name, boolean inside, String base) {
        this.resolver = resolver;
        this.tree = tree;
        this.name = name;
        this.inside = inside;
        this.base = base;
    }

    /** Vero se la cartella è stata fatta per il backup: ha il nome dell'app, o è nuova e vuota. `id` è quello di Android, «volume:percorso». */
    static boolean madeForBackup(String id, String name, boolean empty) {
        if (key(name).replaceAll("[ _-]", "").contains(key(NAME))) return true;
        String path = key(id.substring(id.indexOf(':') + 1));
        return empty && !path.isEmpty() && !SHARED.contains(path);
    }

    /** Vero se un file dice che lì c'è già un backup, anche se il primo si è interrotto prima dell'indice. */
    static boolean isMark(String path, long size) {
        return path.equals(INDEX) || path.equals(INDEX + ".parziale") || (path.equals(".nomedia") && size == MARK_BYTES);
    }

    /** Una cartella appena scelta: il backup sta lì, se ne contiene già uno o è fatta apposta, altrimenti in una MemoryStack lì dentro. */
    static FolderTree picked(ContentResolver resolver, Uri tree) throws IOException {
        String id = DocumentsContract.getTreeDocumentId(tree);
        FolderTree root = new FolderTree(resolver, tree, "", false, id);
        Entry self = root.look(id, "");
        if (self == null) throw new FileNotFoundException();
        String name = self.path;
        String child = null;
        boolean isBackup = name.equalsIgnoreCase(NAME);
        boolean empty = true;
        for (Entry entry : root.children(id, "")) {
            empty = false;
            if (!entry.isDir && isMark(entry.path, entry.size)) isBackup = true;
            if (entry.isDir && entry.path.equalsIgnoreCase(NAME)) child = entry.id;
        }
        if (child == null && madeForBackup(id, name, empty)) isBackup = true;
        return isBackup ? new FolderTree(resolver, tree, name, false, id) : new FolderTree(resolver, tree, name, true, child);
    }

    /** Un percorso è «nome» o «cartella/nome», e non porta altrove. */
    static boolean goodPath(String path) {
        if (path == null) return false;
        String[] parts = path.split("/", -1);
        if (parts.length > 2) return false;
        for (String part : parts) if (part.isEmpty() || part.equals(".") || part.equals("..") || part.indexOf('\\') >= 0 || part.indexOf('\0') >= 0) return false;
        return true;
    }

    /** Due percorsi con la stessa chiave per Android sono lo stesso file. Come pathKey in src/core/folderPlan.ts. */
    static String key(String path) {
        return Normalizer.normalize(path, Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
    }

    private static String nameOf(String path) {
        return path.substring(path.indexOf('/') + 1);
    }

    private static String dirOf(String path) {
        int slash = path.indexOf('/');
        return slash < 0 ? "" : path.substring(0, slash);
    }

    /** Vero per la memoria del telefono, falso per una chiavetta o una scheda SD. */
    boolean onPhone() {
        String id = DocumentsContract.getTreeDocumentId(tree);
        return !"com.android.externalstorage.documents".equals(tree.getAuthority()) || id.startsWith("primary:") || id.startsWith("home:");
    }

    /** Vero se il permesso c'è ancora: l'utente può toglierlo dalle Impostazioni. */
    boolean allowed() {
        for (UriPermission p : resolver.getPersistedUriPermissions()) if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) return true;
        return false;
    }

    /** Vero se la cartella c'è: può essere stata spostata o cancellata, o la chiavetta tolta. */
    boolean exists() {
        try {
            Entry entry = base == null ? null : look(base, "");
            return entry != null && entry.isDir;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private Uri uri(String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    private static Entry entry(Cursor row, String dir) {
        boolean isDir = Document.MIME_TYPE_DIR.equals(row.getString(2));
        return new Entry(row.getString(0), dir + row.getString(1), isDir, isDir ? -1 : row.getLong(3), row.getLong(4));
    }

    /** Un documento da vicino; `dir` si mette davanti al nome. */
    private Entry look(String id, String dir) throws IOException {
        try (Cursor row = resolver.query(uri(id), COLUMNS, null, null, null)) {
            if (row == null) throw new IOException("query");
            return row.moveToFirst() ? entry(row, dir) : null;
        }
    }

    private List<Entry> children(String id, String dir) throws IOException {
        List<Entry> out = new ArrayList<>();
        try (Cursor rows = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), COLUMNS, null, null, null)) {
            // Un elenco che non arriva non è una cartella vuota: scambiandoli si ricopierebbe tutto.
            if (rows == null) throw new IOException("query");
            while (rows.moveToNext()) out.add(entry(rows, dir));
        }
        return out;
    }

    /** Guarda di nuovo cosa c'è. Una cartella che non esiste ancora è vuota; una che non risponde è un errore. */
    List<Entry> list() throws IOException {
        entries = new HashMap<>();
        List<Entry> files = new ArrayList<>();
        if (base == null) return files;
        if (!exists()) throw new FileNotFoundException();
        for (Entry top : children(base, "")) {
            entries.put(key(top.path), top);
            if (!top.isDir) {
                files.add(top);
                continue;
            }
            for (Entry entry : children(top.id, top.path + "/")) {
                entries.put(key(entry.path), entry);
                files.add(entry);
            }
        }
        return files;
    }

    /** Il file di un percorso; null se non c'è, o se è una cartella. */
    Entry find(String path) throws IOException {
        if (entries == null) list();
        Entry entry = entries.get(key(path));
        return entry == null || entry.isDir ? null : entry;
    }

    /** Crea MemoryStack, se manca. */
    void createBase() throws IOException {
        if (base != null) return;
        base = make(DocumentsContract.getTreeDocumentId(tree), Document.MIME_TYPE_DIR, NAME, "").id;
        entries = null;
    }

    /** Crea un documento e controlla che si chiami come chiesto. */
    private Entry make(String parent, String mime, String name, String dir) throws IOException {
        Uri made = DocumentsContract.createDocument(resolver, uri(parent), mime, name);
        if (made == null) throw new IOException("crea");
        Entry entry = look(DocumentsContract.getDocumentId(made), dir);
        if (entry == null) throw new IOException("crea");
        if (!key(entry.path).equals(key(dir + name))) {
            DocumentsContract.deleteDocument(resolver, made);
            throw new IOException("nome occupato");
        }
        return entry;
    }

    /** Crea un file vuoto, e la sua sottocartella se manca. Non riusa mai un nome che c'è già. */
    Entry create(String path) throws IOException {
        if (entries == null) list();
        if (entries.containsKey(key(path))) throw new IOException("nome occupato");
        String dir = dirOf(path);
        String parent = base;
        if (!dir.isEmpty()) {
            Entry folder = entries.get(key(dir));
            if (folder == null) {
                folder = make(base, Document.MIME_TYPE_DIR, dir, "");
                entries.put(key(dir), folder);
            }
            if (!folder.isDir) throw new IOException("nome occupato");
            parent = folder.id;
        }
        Entry entry = make(parent, BINARY, nameOf(path), dir.isEmpty() ? "" : dir + "/");
        entries.put(key(path), entry);
        return entry;
    }

    InputStream read(Entry entry) throws IOException {
        InputStream in = resolver.openInputStream(uri(entry.id));
        if (in == null) throw new IOException("apri");
        return in;
    }

    /** Apre un file per riscriverlo da capo. close() torna quando è davvero sul disco. */
    OutputStream write(Entry entry) throws IOException {
        ParcelFileDescriptor file = resolver.openFileDescriptor(uri(entry.id), "wt");
        if (file == null) throw new IOException("apri");
        return new FileOutputStream(file.getFileDescriptor()) {
            private boolean closed = false;

            @Override
            public void close() throws IOException {
                if (closed) return;
                closed = true;
                try (ParcelFileDescriptor end = file) {
                    getFD().sync();
                } finally {
                    super.close();
                }
            }
        };
    }

    /** Rilegge grandezza e data di un file appena scritto. */
    Entry refresh(String path) throws IOException {
        Entry old = find(path);
        Entry now = old == null ? null : look(old.id, dirOf(old.path).isEmpty() ? "" : dirOf(old.path) + "/");
        if (now == null) throw new FileNotFoundException();
        entries.put(key(path), now);
        return now;
    }

    /** Rinomina dentro la stessa cartella. Se il nome è occupato non cambia niente. */
    Entry rename(String from, String to) throws IOException {
        Entry entry = find(from);
        if (entry == null) throw new FileNotFoundException();
        if (!key(dirOf(from)).equals(key(dirOf(to)))) throw new IOException("cartella diversa");
        if (!key(from).equals(key(to)) && entries.containsKey(key(to))) throw new IOException("nome occupato");
        // Il percorso cambia l'indirizzo: quello di prima da qui in poi non vale più.
        Uri moved = DocumentsContract.renameDocument(resolver, uri(entry.id), nameOf(to));
        String id = moved == null ? entry.id : DocumentsContract.getDocumentId(moved);
        entries.remove(key(from));
        Entry now = look(id, dirOf(to).isEmpty() ? "" : dirOf(to) + "/");
        if (now == null) throw new IOException("rinomina");
        entries.put(key(now.path), now);
        if (!key(now.path).equals(key(to))) throw new IOException("nome occupato");
        return now;
    }

    void delete(Entry entry) throws IOException {
        if (!DocumentsContract.deleteDocument(resolver, uri(entry.id))) throw new IOException("cancella");
        entries.remove(key(entry.path));
    }

    /** I byte liberi dove sta la cartella; -1 se non si sa. */
    long freeSpace() {
        try (ParcelFileDescriptor dir = resolver.openFileDescriptor(uri(base == null ? DocumentsContract.getTreeDocumentId(tree) : base), "r")) {
            if (dir == null) return -1;
            StructStatVfs space = Os.fstatvfs(dir.getFileDescriptor());
            return space.f_bavail * space.f_frsize;
        } catch (ErrnoException | IOException | RuntimeException e) {
            return -1;
        }
    }
}
