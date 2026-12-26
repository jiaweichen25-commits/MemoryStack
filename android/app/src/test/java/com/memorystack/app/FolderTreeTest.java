/*
 * I percorsi che FolderTree accetta: un nome, o una cartella e un nome. Gli altri potrebbero portare fuori dalla cartella di backup.
 */
package com.memorystack.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class FolderTreeTest {

    @Test
    public void percorsiAmmessi() {
        for (String path : new String[] { "a.pdf", "Leggere/a.pdf", ".nomedia", "Leggere/a..b.pdf", "Leggere/Perch\u00e9 no (2).pdf" }) assertTrue(path, FolderTree.goodPath(path));
        for (String path : new String[] { null, "", "/", "/a", "a/", "a/b/c", "a//b", "..", ".", "../a", "Leggere/..", "Leggere/.", "a\\b", "a\0b" }) assertFalse("" + path, FolderTree.goodPath(path));
    }

    /** Come pathKey in src/core/folderPlan.ts: per Android sono lo stesso file. */
    @Test
    public void stessoNome() {
        assertEquals(FolderTree.key("Leggere/PERCHE\u0301.pdf"), FolderTree.key("leggere/perch\u00e9.PDF"));
        assertNotEquals(FolderTree.key("Leggere/a.pdf"), FolderTree.key("Video/a.pdf"));
    }

    /** Una cartella che ha già il nome dell'app si usa così com'è: dentro non se ne crea un'altra uguale. */
    @Test
    public void giaSua() {
        for (String name : new String[] { "MemoryStack", "memorystack", "Backup_MemoryStack", "Memory Stack" }) assertTrue(name, FolderTree.isOurs(name));
    }

    /** In tutte le altre, anche nuove e vuote, l'app crea la sua MemoryStack. */
    @Test
    public void nonSua() {
        for (String name : new String[] { "Backup", "Documents", "Copie", "CHIAVETTA", "" }) assertFalse(name, FolderTree.isOurs(name));
    }

    /** Il primo backup interrotto non ha ancora l'indice: la cartella si riconosce dal suo segno, il .nomedia con dentro un id. */
    @Test
    public void riconosciuta() {
        assertTrue(FolderTree.isMark("MemoryStack.json", 10));
        assertTrue(FolderTree.isMark("MemoryStack.json.parziale", 0));
        assertTrue(FolderTree.isMark(".nomedia", 36));
        assertFalse("quello di un'altra app", FolderTree.isMark(".nomedia", 0));
        assertFalse(FolderTree.isMark("Reti.pdf", 36));
    }
}
