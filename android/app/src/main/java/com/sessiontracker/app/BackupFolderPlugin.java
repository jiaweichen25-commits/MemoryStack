/*
 * Il plugin Capacitor "BackupFolder" (spec Backup §9): la cartella di backup scelta dall'utente, con la copia dei file nei due versi e le chiavi dei
 * riservati. Fa operazioni piccole, una alla volta su un thread suo; quali fare, e in che ordine, lo decide la pagina (src/ui/folderUpdate.ts e
 * folderRestore.ts, attraverso src/platform/backupFolder.ts). Gli errori portano solo un codice: mai nomi, password o contenuti. Si registra in MainActivity.
 */
package com.sessiontracker.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.OperationCanceledException;
import android.os.SystemClock;
import android.system.ErrnoException;
import android.system.OsConstants;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;
import java.util.function.Supplier;
import javax.crypto.AEADBadTagException;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "BackupFolder")
public class BackupFolderPlugin extends Plugin {

    /** Lo spazio che resta sempre libero, lo stesso di FREE_BYTES in src/core/video.ts. */
    private static final long FREE_BYTES = 200_000_000;
    private static final int CHUNK = 1 << 20;
    /** Ogni quanti pezzi si guarda lo spazio: chiederlo alla cartella costa più che copiare un pezzo. */
    private static final int SPACE_EVERY = 16;
    private static final long PROGRESS_MS = 200;
    private static final int GRANT = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    /** Un errore con il suo codice (FolderErrorCode in src/platform/backupFolder.ts). */
    private static final class Failure extends Exception {

        final String code;

        Failure(String code) {
            super(code);
            this.code = code;
        }
    }

    private interface Work {
        JSObject run() throws Exception;
    }

    /** Un thread solo: le operazioni restano nell'ordine in cui la pagina le chiede. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> new Thread(r, "backup-folder"));
    /** La copia in corso o in attesa, per annullarla. */
    private volatile CancellationSignal copying;
    private volatile boolean destroyed = false;
    private SharedPreferences saved;
    private FolderKeys keys;
    /** La cartella dell'app e quella appena scelta. Si usano solo dal thread del plugin. */
    private FolderTree mine;
    private FolderTree picked;

    @Override
    public void load() {
        saved = getContext().getSharedPreferences("backup-folder", Context.MODE_PRIVATE);
        keys = new FolderKeys(getContext());
        String tree = saved.getString("tree", null);
        if (tree == null) return;
        mine = new FolderTree(resolver(), Uri.parse(tree), saved.getString("name", ""), saved.getBoolean("inside", true), saved.getString("base", null));
        mine.inUse = true;
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        CancellationSignal current = copying;
        if (current != null) current.cancel();
        worker.shutdown();
        super.handleOnDestroy();
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    /** Fa un lavoro sul thread del plugin e risponde. `tree`: la cartella che usa, per capire se un errore vuol dire che è sparita; null se nessuna. */
    private void run(PluginCall call, Supplier<FolderTree> tree, Work work) {
        worker.execute(() -> {
            String code;
            try {
                JSObject answer = work.run();
                if (!destroyed) call.resolve(answer);
                return;
            } catch (Exception e) {
                code = codeOf(e, tree == null ? null : tree.get());
            }
            if (!destroyed) call.reject(code, code);
        });
    }

    private static String codeOf(Exception e, FolderTree tree) {
        if (e instanceof Failure) return ((Failure) e).code;
        if (e instanceof OperationCanceledException) return "CANCELLED";
        if (e instanceof SealedStream.Damaged) return "DAMAGED";
        for (Throwable cause = e; cause != null; cause = cause.getCause()) {
            if (cause instanceof ErrnoException && ((ErrnoException) cause).errno == OsConstants.ENOSPC) return "NO_SPACE";
        }
        // La cartella può sparire in qualunque momento: allora è questo che va detto, non che un file non va.
        if (tree != null && tree.base != null && !tree.exists()) return lost(tree);
        return "FAILED";
    }

    /** Perché una cartella non risponde. Quella appena scelta non ha ancora un permesso duraturo da perdere. */
    private static String lost(FolderTree tree) {
        return tree.inUse && !tree.allowed() ? "DENIED" : "MISSING";
    }

    private FolderTree treeOf(PluginCall call) {
        return "picked".equals(call.getString("where", "mine")) ? picked : mine;
    }

    private static FolderTree need(FolderTree tree) throws Failure {
        if (tree == null) throw new Failure("MISSING");
        return tree;
    }

    private static String path(PluginCall call, String name) throws Failure {
        String path = call.getString(name);
        if (!FolderTree.goodPath(path)) throw new Failure("FAILED");
        return path;
    }

    private byte[] key(String keyId) throws Failure {
        byte[] key = keyId == null ? null : keys.get(keyId);
        if (key == null) throw new Failure("NO_KEY");
        return key;
    }

    // La cartella

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
            .addFlags(GRANT | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "onPicked");
        } catch (RuntimeException e) {
            call.reject("FAILED", "FAILED");
        }
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri tree = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        run(call, null, () -> {
            if (tree == null) return new JSObject();
            picked = FolderTree.picked(resolver(), tree);
            return new JSObject().put("place", place(picked));
        });
    }

    private static JSObject place(FolderTree tree) {
        return new JSObject().put("name", tree.name).put("onPhone", tree.onPhone()).put("inside", tree.inside);
    }

    @PluginMethod
    public void adopt(PluginCall call) {
        run(call, () -> picked, () -> {
            FolderTree next = need(picked);
            FolderTree old = mine;
            resolver().takePersistableUriPermission(next.tree, GRANT);
            next.createBase();
            boolean written = saved
                .edit()
                .putString("tree", next.tree.toString())
                .putString("name", next.name)
                .putBoolean("inside", next.inside)
                .putString("base", next.base)
                .commit();
            if (!written) throw new Failure("FAILED");
            next.inUse = true;
            mine = next;
            if (old != null && !old.tree.equals(next.tree)) {
                try {
                    resolver().releasePersistableUriPermission(old.tree, GRANT);
                } catch (SecurityException e) {
                    // Il permesso era già stato tolto dalle Impostazioni.
                }
            }
            return new JSObject();
        });
    }

    @PluginMethod
    public void mine(PluginCall call) {
        run(call, null, () -> {
            if (mine == null) return new JSObject();
            String state = !mine.allowed() ? "denied" : mine.exists() ? "ok" : "missing";
            return new JSObject().put("place", place(mine)).put("state", state);
        });
    }

    @PluginMethod
    public void list(PluginCall call) {
        run(call, () -> treeOf(call), () -> {
            JSArray files = new JSArray();
            for (FolderTree.Entry e : need(treeOf(call)).list()) files.put(new JSObject().put("path", e.path).put("size", e.size).put("modified", e.modified));
            return new JSObject().put("files", files);
        });
    }

    @PluginMethod
    public void freeSpace(PluginCall call) {
        run(call, null, () -> {
            JSObject answer = new JSObject().put("phone", getContext().getFilesDir().getUsableSpace());
            long folder = mine == null ? -1 : mine.freeSpace();
            return folder < 0 ? answer : answer.put("folder", folder);
        });
    }

    // I testi

    @PluginMethod
    public void readText(PluginCall call) {
        run(call, () -> treeOf(call), () -> {
            FolderTree tree = need(treeOf(call));
            // Si guarda di nuovo la cartella: il file può averlo cambiato o tolto un altro.
            tree.list();
            FolderTree.Entry entry = tree.find(path(call, "path"));
            JSObject answer = new JSObject();
            if (entry == null) return answer;
            try (InputStream in = tree.read(entry)) {
                return answer.put("text", readAll(in));
            }
        });
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] chunk = new byte[CHUNK];
        for (int n; (n = in.read(chunk)) >= 0; ) out.write(chunk, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        run(call, () -> mine, () -> {
            FolderTree tree = need(mine);
            String path = path(call, "path");
            byte[] bytes = call.getString("text", "").getBytes(StandardCharsets.UTF_8);
            FolderTree.Entry entry = tree.find(path);
            if (entry == null) entry = tree.create(path);
            try (OutputStream out = tree.write(entry)) {
                out.write(bytes);
            }
            if (tree.refresh(path).size != bytes.length) throw new Failure("FAILED");
            return new JSObject();
        });
    }

    @PluginMethod
    public void discard(PluginCall call) {
        run(call, () -> mine, () -> {
            String path = path(call, "path");
            if (path.contains("/")) throw new Failure("FAILED");
            FolderTree.Entry entry = need(mine).find(path);
            if (entry != null) mine.delete(entry);
            return new JSObject();
        });
    }

    @PluginMethod
    public void sealText(PluginCall call) {
        run(call, () -> mine, () -> {
            FolderTree tree = need(mine);
            String path = path(call, "path");
            String keyId = call.getString("keyId");
            byte[] key = key(keyId);
            byte[] bytes = call.getString("text", "").getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = SealedStream.seal(key, nameOf(path), tree.write(tree.create(path)))) {
                out.write(bytes);
            }
            FolderTree.Entry entry = tree.refresh(path);
            if (entry.size != SealedStream.sealedSize(bytes.length)) throw new Failure("FAILED");
            return written(entry, sha256().digest(bytes), keyId);
        });
    }

    @PluginMethod
    public void openText(PluginCall call) {
        run(call, () -> treeOf(call), () -> {
            FolderTree tree = need(treeOf(call));
            String path = path(call, "path");
            byte[] key = key(call.getString("keyId"));
            FolderTree.Entry entry = tree.find(path);
            if (entry == null) throw new Failure("NOT_FOUND");
            try (InputStream in = SealedStream.open(key, nameOf(path), tree.read(entry))) {
                return new JSObject().put("text", readAll(in));
            }
        });
    }

    private static String nameOf(String path) {
        return path.substring(path.indexOf('/') + 1);
    }

    private static MessageDigest sha256() throws GeneralSecurityException {
        return MessageDigest.getInstance("SHA-256");
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return out.toString();
    }

    /** Un FolderFile (src/core/folderPlan.ts). */
    private static JSObject written(FolderTree.Entry entry, byte[] digest, String keyId) {
        JSObject file = new JSObject().put("path", entry.path).put("size", entry.size).put("modified", entry.modified).put("sha256", hex(digest));
        return keyId == null ? file : file.put("keyId", keyId);
    }

    // Le copie

    /** La cartella dei file importati: la stessa di DOCUMENTS_DIR in src/platform/documentFiles.ts. */
    private File inApp(String fileName) throws Failure {
        if (fileName == null || fileName.contains("/") || !FolderTree.goodPath(fileName)) throw new Failure("FAILED");
        return new File(new File(getContext().getFilesDir(), "documents"), fileName);
    }

    private interface Space {
        long free();
    }

    /** Copia tutto, racconta a che punto è, si ferma se la si annulla o se lo spazio finisce. Risponde con quanti byte ha letto. */
    private long pump(InputStream in, OutputStream out, MessageDigest digest, String path, long size, Space space, CancellationSignal signal) throws IOException, Failure {
        byte[] chunk = new byte[CHUNK];
        long done = 0;
        long told = 0;
        for (int i = 0, n; (n = in.read(chunk)) >= 0; i++) {
            signal.throwIfCanceled();
            if (i % SPACE_EVERY == 0) {
                long free = space.free();
                if (free >= 0 && free < FREE_BYTES) throw new Failure("NO_SPACE");
            }
            out.write(chunk, 0, n);
            digest.update(chunk, 0, n);
            done += n;
            long now = SystemClock.elapsedRealtime();
            if (size > 0 && now - told >= PROGRESS_MS && !destroyed) {
                told = now;
                notifyListeners("progress", new JSObject().put("path", path).put("fraction", Math.min(1.0, (double) done / size)));
            }
        }
        return done;
    }

    private void copy(PluginCall call, Supplier<FolderTree> tree, Function<CancellationSignal, Work> work) {
        // Si segna prima di mettersi in fila: un cancel arrivato subito dopo trova già la sua copia.
        CancellationSignal signal = new CancellationSignal();
        copying = signal;
        run(call, tree, () -> {
            try {
                signal.throwIfCanceled();
                return work.apply(signal).run();
            } finally {
                if (copying == signal) copying = null;
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        CancellationSignal current = copying;
        if (current != null) current.cancel();
        call.resolve();
    }

    @PluginMethod
    public void copyIn(PluginCall call) {
        copy(call, () -> mine, signal -> () -> {
            FolderTree tree = need(mine);
            File source = inApp(call.getString("fileName"));
            String path = path(call, "path");
            String keyId = call.getString("keyId");
            byte[] key = keyId == null ? null : key(keyId);
            if (!source.isFile()) throw new Failure("NOT_FOUND");
            String partial = path + ".parziale";
            FolderTree.Entry made = tree.create(partial);
            boolean finished = false;
            try {
                MessageDigest digest = sha256();
                long size = source.length();
                long done;
                try (InputStream in = new FileInputStream(source); OutputStream file = tree.write(made); OutputStream out = key == null ? file : SealedStream.seal(key, nameOf(path), file)) {
                    done = pump(in, out, digest, path, size, tree::freeSpace, signal);
                }
                signal.throwIfCanceled();
                // Il nome vero solo a un file intero: chi guarda la cartella non deve scambiarne uno a metà per buono.
                if (done != size || tree.refresh(partial).size != (key == null ? size : SealedStream.sealedSize(size))) throw new Failure("FAILED");
                JSObject answer = written(tree.rename(partial, path), digest.digest(), keyId);
                finished = true;
                return answer;
            } finally {
                if (!finished) discardPartial(tree, partial);
            }
        });
    }

    /** Toglie la copia rimasta a metà, se si riesce: altrimenti la toglierà il prossimo aggiornamento, che la trova nel diario. */
    private static void discardPartial(FolderTree tree, String partial) {
        try {
            FolderTree.Entry left = tree.find(partial);
            if (left != null) tree.delete(left);
        } catch (IOException | RuntimeException e) {
            // Resta il primo errore, che è quello da dire.
        }
    }

    @PluginMethod
    public void copyOut(PluginCall call) {
        copy(call, () -> treeOf(call), signal -> () -> {
            FolderTree tree = need(treeOf(call));
            JSObject file = call.getObject("file", new JSObject());
            String path = goodPath(file);
            File target = inApp(call.getString("fileName"));
            if (target.exists()) return new JSObject();
            String keyId = file.getString("keyId");
            byte[] key = keyId == null ? null : key(keyId);
            FolderTree.Entry entry = tree.find(path);
            if (entry == null) throw new Failure("NOT_FOUND");
            // Da parte finché non è controllato: in documents/ entra solo un file intero, con un'operazione sola.
            File aside = new File(getContext().getFilesDir(), "restore");
            aside.mkdirs();
            // Quello che c'è già è di un ripristino chiuso a metà: file grandi, e magari in chiaro. I lavori sono uno alla volta, quindi non serve a nessuno.
            File[] old = aside.listFiles();
            if (old != null) for (File left : old) left.delete();
            target.getParentFile().mkdirs();
            File copy = new File(aside, target.getName());
            try {
                MessageDigest digest = sha256();
                try (InputStream raw = tree.read(entry); InputStream in = key == null ? raw : SealedStream.open(key, nameOf(path), raw); FileOutputStream out = new FileOutputStream(copy)) {
                    pump(in, out, digest, path, entry.size, aside::getUsableSpace, signal);
                    out.getFD().sync();
                }
                signal.throwIfCanceled();
                if (!hex(digest.digest()).equals(file.getString("sha256"))) throw new Failure("DAMAGED");
                if (!copy.renameTo(target)) throw new Failure("FAILED");
                return new JSObject();
            } finally {
                copy.delete();
            }
        });
    }

    private static String goodPath(JSObject file) throws Failure {
        String path = file.getString("path");
        if (!FolderTree.goodPath(path)) throw new Failure("FAILED");
        return path;
    }

    @PluginMethod
    public void rename(PluginCall call) {
        run(call, () -> mine, () -> {
            FolderTree tree = need(mine);
            String from = path(call, "from");
            if (tree.find(from) == null) throw new Failure("NOT_FOUND");
            return new JSObject().put("path", tree.rename(from, path(call, "to")).path);
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        run(call, () -> mine, () -> {
            FolderTree tree = need(mine);
            JSObject file = call.getObject("file", new JSObject());
            FolderTree.Entry found = tree.find(goodPath(file));
            // Com'è adesso, non com'era nell'elenco: può averlo cambiato qualcuno mentre si copiava.
            FolderTree.Entry entry = found == null ? null : tree.refresh(found.path);
            boolean ours = entry == null || isOurs(tree, entry, file);
            if (entry != null && ours) tree.delete(entry);
            return new JSObject().put("removed", ours);
        });
    }

    /** Vero se è ancora il file che l'app ha scritto. La data cambia anche da sola, passando per un computer: allora decide l'impronta. */
    private static boolean isOurs(FolderTree tree, FolderTree.Entry entry, JSObject file) throws IOException, GeneralSecurityException {
        if (entry.size != file.optLong("size", -1)) return false;
        if (entry.modified == file.optLong("modified", -1) || file.has("keyId")) return true;
        MessageDigest digest = sha256();
        try (InputStream in = tree.read(entry)) {
            byte[] chunk = new byte[CHUNK];
            for (int n; (n = in.read(chunk)) >= 0; ) digest.update(chunk, 0, n);
        }
        return hex(digest.digest()).equals(file.optString("sha256"));
    }

    // Le chiavi

    private static JSObject json(KeyLock lock) {
        return new JSObject()
            .put("keyId", lock.keyId)
            .put("kdf", "PBKDF2-HMAC-SHA256")
            .put("rounds", lock.rounds)
            .put("salt", Base64.encodeToString(lock.salt, Base64.NO_WRAP))
            .put("iv", Base64.encodeToString(lock.iv, Base64.NO_WRAP))
            .put("key", Base64.encodeToString(lock.key, Base64.NO_WRAP));
    }

    private static KeyLock lock(JSONObject json) throws Failure {
        try {
            return new KeyLock(json.getString("keyId"), json.getInt("rounds"), bytes(json, "salt"), bytes(json, "iv"), bytes(json, "key"));
        } catch (JSONException | IllegalArgumentException e) {
            throw new Failure("DAMAGED");
        }
    }

    private static byte[] bytes(JSONObject json, String name) throws JSONException {
        return Base64.decode(json.getString(name), Base64.NO_WRAP);
    }

    private static char[] password(PluginCall call) {
        return call.getString("password", "").toCharArray();
    }

    @PluginMethod
    public void newKey(PluginCall call) {
        run(call, null, () -> json(keys.create(password(call))));
    }

    @PluginMethod
    public void hasKey(PluginCall call) {
        run(call, null, () -> new JSObject().put("has", keys.get(call.getString("keyId", "")) != null));
    }

    @PluginMethod
    public void changePassword(PluginCall call) {
        run(call, null, () -> {
            String keyId = call.getString("keyId");
            return json(KeyLock.close(key(keyId), keyId, password(call)));
        });
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        run(call, null, () -> {
            try {
                keys.unlock(lock(call.getObject("lock", new JSObject())), password(call));
            } catch (AEADBadTagException e) {
                throw new Failure("WRONG_PASSWORD");
            } catch (GeneralSecurityException | IllegalArgumentException e) {
                throw new Failure("DAMAGED");
            }
            return new JSObject();
        });
    }

    @PluginMethod
    public void keepKey(PluginCall call) {
        run(call, null, () -> {
            if (!keys.keep(call.getString("keyId", ""))) throw new Failure("NO_KEY");
            return new JSObject();
        });
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getBridge().executeOnMainThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }
}
