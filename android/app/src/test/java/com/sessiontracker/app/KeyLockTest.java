/*
 * La password dei riservati (KeyLock): apre la chiave principale solo quella giusta, comunque si scrivano gli accenti.
 */
package com.sessiontracker.app;

import static org.junit.Assert.*;

import java.util.Arrays;
import javax.crypto.AEADBadTagException;
import org.junit.Test;

public class KeyLockTest {

    private final byte[] master = KeyLock.newKey();

    private void refused(KeyLock lock, String password) throws Exception {
        try {
            lock.open(password.toCharArray());
            fail(password);
        } catch (AEADBadTagException expected) {}
    }

    @Test
    public void apreSoloLaPasswordGiusta() throws Exception {
        KeyLock lock = KeyLock.close(master, "k1", "cavallo blu".toCharArray());
        assertArrayEquals(master, lock.open("cavallo blu".toCharArray()));
        refused(lock, "cavallo Blu");
        refused(lock, "");
    }

    @Test
    public void gliAccentiValgonoInTuttiEDueIModi() throws Exception {
        KeyLock lock = KeyLock.close(master, "k1", "perch\u00e9 no".toCharArray());
        assertArrayEquals(master, lock.open("perche\u0301 no".toCharArray()));
        refused(lock, "perche no");
    }

    @Test
    public void iValoriSonoQuelliDellaSpec() throws Exception {
        KeyLock lock = KeyLock.close(master, "k1", "cavallo blu".toCharArray());
        assertEquals(32, master.length);
        assertEquals(600_000, lock.rounds);
        assertEquals(16, lock.salt.length);
        assertEquals("k1", lock.keyId);
        assertFalse(Arrays.equals(lock.salt, KeyLock.close(master, "k1", "cavallo blu".toCharArray()).salt));
        assertFalse(Arrays.equals(KeyLock.newKey(), KeyLock.newKey()));
    }

    /** Il lock di una chiave non vale per un'altra, e quello riletto dalla cartella funziona come quello appena creato. */
    @Test
    public void siRileggeEValeSoloPerLaSuaChiave() throws Exception {
        KeyLock lock = KeyLock.close(master, "k1", "cavallo blu".toCharArray());
        KeyLock read = new KeyLock(lock.keyId, lock.rounds, lock.salt, lock.iv, lock.key);
        assertArrayEquals(master, read.open("cavallo blu".toCharArray()));
        refused(new KeyLock("k2", lock.rounds, lock.salt, lock.iv, lock.key), "cavallo blu");
    }

    /** Un lock preso da una cartella rovinata non deve tenere occupato il telefono per ore, né accettare una chiave debole. */
    @Test
    public void giriImpossibiliSiRifiutano() throws Exception {
        KeyLock lock = KeyLock.close(master, "k1", "cavallo blu".toCharArray());
        for (int rounds : new int[] { 0, -1, 1000, Integer.MAX_VALUE }) {
            try {
                new KeyLock("k1", rounds, lock.salt, lock.iv, lock.key).open("cavallo blu".toCharArray());
                fail("" + rounds);
            } catch (IllegalArgumentException expected) {}
        }
    }
}
