/*
 * Il formato dei file riservati (SealedStream) contro Tink, la libreria che lo ha definito: ognuno dei due legge quello che scrive l'altro.
 * E un file toccato in qualunque modo non si apre.
 */
package com.sessiontracker.app;

import static org.junit.Assert.*;

import com.google.crypto.tink.subtle.AesGcmHkdfStreaming;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Random;
import org.junit.Test;

public class SealedStreamTest {

    private static final int SEGMENT = 1 << 20;
    private static final int FIRST = SEGMENT - 40 - 16;
    private static final int NEXT = SEGMENT - 16;
    /** Vuoto, piccolo, e intorno ai confini dei pezzi. */
    private static final int[] SIZES = { 0, 1, FIRST - 1, FIRST, FIRST + 1, FIRST + NEXT - 1, FIRST + NEXT, FIRST + NEXT + 1, 5_000_000 };
    private static final String NAME = "8f3a07d2c1.cifrato";
    private final byte[] key = bytes(32, 1);

    private static byte[] bytes(int n, long seed) {
        byte[] b = new byte[n];
        new Random(seed).nextBytes(b);
        return b;
    }

    private byte[] seal(byte[] plain) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (OutputStream sealed = SealedStream.seal(key, NAME, out)) {
            // A pezzi di misura strana, come arrivano da una copia.
            for (int i = 0; i < plain.length; i += 77_777) sealed.write(plain, i, Math.min(77_777, plain.length - i));
        }
        return out.toByteArray();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] chunk = new byte[65_537];
        for (int n; (n = in.read(chunk)) >= 0; ) out.write(chunk, 0, n);
        return out.toByteArray();
    }

    private byte[] open(byte[] sealed) throws Exception {
        return readAll(SealedStream.open(key, NAME, new ByteArrayInputStream(sealed)));
    }

    private AesGcmHkdfStreaming tink() throws Exception {
        return new AesGcmHkdfStreaming(key, "HmacSha256", 32, SEGMENT, 0);
    }

    private void refused(byte[] sealed, String why) throws Exception {
        try {
            open(sealed);
        } catch (SealedStream.Damaged expected) {
            return;
        }
        fail(why);
    }

    @Test
    public void tinkApreQuelloCheScriviamo() throws Exception {
        for (int size : SIZES) {
            byte[] plain = bytes(size, size);
            byte[] back = readAll(tink().newDecryptingStream(new ByteArrayInputStream(seal(plain)), NAME.getBytes(StandardCharsets.UTF_8)));
            assertArrayEquals("" + size, plain, back);
        }
    }

    @Test
    public void apriamoQuelloCheScriveTink() throws Exception {
        for (int size : SIZES) {
            byte[] plain = bytes(size, size);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (OutputStream sealed = tink().newEncryptingStream(out, NAME.getBytes(StandardCharsets.UTF_8))) {
                sealed.write(plain);
            }
            assertArrayEquals("" + size, plain, open(out.toByteArray()));
        }
    }

    @Test
    public void laGrandezzaSiSaPrima() throws Exception {
        for (int size : SIZES) assertEquals("" + size, seal(new byte[size]).length, SealedStream.sealedSize(size));
    }

    @Test
    public void unByteCambiatoOvunqueNonSiApre() throws Exception {
        byte[] sealed = seal(bytes(FIRST + NEXT + 9, 3));
        // La lunghezza, il sale, il prefisso, l'inizio e la fine di ogni pezzo.
        for (int at : new int[] { 0, 1, 32, 33, 39, 40, SEGMENT - 1, SEGMENT, 2 * SEGMENT - 1, 2 * SEGMENT, sealed.length - 1 }) {
            byte[] touched = sealed.clone();
            touched[at] ^= 1;
            refused(touched, "byte " + at);
        }
    }

    @Test
    public void pezziTagliatiTolitiOScambiati() throws Exception {
        byte[] sealed = seal(bytes(FIRST + 3 * NEXT, 4));
        assertEquals(4 * SEGMENT, sealed.length);
        for (int end : new int[] { 0, 1, 40, 41, SEGMENT, 2 * SEGMENT, 3 * SEGMENT, sealed.length - 1 }) refused(Arrays.copyOf(sealed, end), "tagliato a " + end);
        byte[] swapped = sealed.clone();
        System.arraycopy(sealed, SEGMENT, swapped, 2 * SEGMENT, SEGMENT);
        System.arraycopy(sealed, 2 * SEGMENT, swapped, SEGMENT, SEGMENT);
        refused(swapped, "scambiati");
        byte[] missing = Arrays.copyOf(sealed, 3 * SEGMENT);
        System.arraycopy(sealed, 2 * SEGMENT, missing, SEGMENT, 2 * SEGMENT);
        refused(missing, "uno tolto in mezzo");
        refused(Arrays.copyOf(sealed, sealed.length + 1), "uno in più");
    }

    @Test
    public void conUnAltroNomeOUnAltraChiaveNonSiApre() throws Exception {
        byte[] sealed = seal(bytes(100, 5));
        try {
            readAll(SealedStream.open(key, "altro.cifrato", new ByteArrayInputStream(sealed)));
            fail("nome");
        } catch (SealedStream.Damaged expected) {}
        try {
            readAll(SealedStream.open(bytes(32, 2), NAME, new ByteArrayInputStream(sealed)));
            fail("chiave");
        } catch (SealedStream.Damaged expected) {}
    }

    @Test
    public void duePassateNonDannoMaiLoStessoFile() throws Exception {
        assertFalse(Arrays.equals(seal(new byte[10]), seal(new byte[10])));
    }
}
