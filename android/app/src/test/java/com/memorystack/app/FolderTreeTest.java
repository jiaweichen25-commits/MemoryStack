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

    /** Una cartella fatta apposta si usa così com'è: dentro non se ne crea un'altra. */
    @Test
    public void fattaApposta() {
        assertTrue("con il nome dell'app", FolderTree.madeForBackup("primary:Backup_MemoryStack", "Backup_MemoryStack", false));
        assertTrue("scritto in un altro modo", FolderTree.madeForBackup("primary:Documents/memory stack", "memory stack", false));
        assertTrue("nuova e vuota", FolderTree.madeForBackup("primary:Copie", "Copie", true));
        assertTrue("nuova dentro Documents", FolderTree.madeForBackup("primary:Documents/Copie", "Copie", true));
        assertTrue("vuota su una chiavetta", FolderTree.madeForBackup("1A2B-3C4D:Copie", "Copie", true));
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

    /** In una cartella con altre cose, o che \u00e8 di tutti, il backup sta in una cartella sua. */
    @Test
    public void nonFattaApposta() {
        assertFalse("ha gi\u00e0 altri file", FolderTree.madeForBackup("primary:Copie", "Copie", false));
        assertFalse("Documents, anche vuota", FolderTree.madeForBackup("primary:Documents", "Documents", true));
        assertFalse("Pictures, anche vuota", FolderTree.madeForBackup("primary:Pictures", "Pictures", true));
        assertFalse("Documents aperta dal suo collegamento", FolderTree.madeForBackup("home:", "Documents", true));
        assertFalse("una chiavetta intera", FolderTree.madeForBackup("1A2B-3C4D:", "CHIAVETTA", true));
    }
}
