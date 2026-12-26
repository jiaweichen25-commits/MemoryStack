/*
 * I percorsi che FolderTree accetta: un nome, o una cartella e un nome. Gli altri potrebbero portare fuori dalla cartella di backup.
 */
package com.sessiontracker.app;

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
}
