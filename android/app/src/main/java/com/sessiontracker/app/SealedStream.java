/*
 * I file riservati della cartella di backup, cifrati (spec Backup §9): il formato «AES256-GCM-HKDF streaming» di Tink, a pezzi da 1 MB.
 * Ogni pezzo si verifica prima di darlo a chi legge, e uno tolto, spostato, tagliato o cambiato si scopre. Con la chiave, i file si aprono anche
 * con Tink stesso: i test (SealedStreamTest) controllano che i due si leggano a vicenda. Solo Java: gira anche fuori da Android.
 *
 *   testa            = 40 (1 byte) || sale (32) || prefisso (7)
 *   chiave del file  = HKDF-SHA256(chiave, sale, nome del file, 32 byte)
 *   nonce del pezzo  = prefisso || numero del pezzo (4 byte) || 1 se è l'ultimo (1 byte)
 */
package com.sessiontracker.app;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

final class SealedStream {

    private static final int SEGMENT = 1 << 20;
    private static final int KEY = 32;
    private static final int PREFIX = 7;
    private static final int HEADER = 1 + KEY + PREFIX;
    private static final int TAG = 16;
    /** Quanto contenuto sta nel primo pezzo, che divide il suo posto con la testa, e negli altri. */
    private static final int FIRST = SEGMENT - HEADER - TAG;
    private static final int NEXT = SEGMENT - TAG;

    private SealedStream() {}

    /** Il file non è quello che era stato scritto, oppure la chiave o il nome non sono i suoi. */
    static final class Damaged extends IOException {}

    /** Quanto pesa cifrato un file di `plain` byte. */
    static long sealedSize(long plain) {
        long more = plain <= FIRST ? 0 : (plain - FIRST + NEXT - 1) / NEXT;
        return HEADER + plain + (1 + more) * TAG;
    }

    /** Cifra ciò che si scrive. L'ultimo pezzo si chiude con close(): prima di allora il file è incompleto e non si apre. */
    static OutputStream seal(byte[] key, String name, OutputStream out) throws GeneralSecurityException, IOException {
        SecureRandom random = new SecureRandom();
        byte[] salt = new byte[KEY];
        byte[] prefix = new byte[PREFIX];
        random.nextBytes(salt);
        random.nextBytes(prefix);
        Segments segments = new Segments(key, salt, prefix, name);
        out.write(HEADER);
        out.write(salt);
        out.write(prefix);
        return new Sealing(segments, out);
    }

    /** Legge un file cifrato. Se un pezzo non torna, read() lancia Damaged, e di quel pezzo non esce niente. */
    static InputStream open(byte[] key, String name, InputStream in) throws GeneralSecurityException, IOException {
        byte[] header = new byte[HEADER];
        if (fill(in, header, 0, HEADER) < HEADER || header[0] != HEADER) throw new Damaged();
        byte[] salt = Arrays.copyOfRange(header, 1, 1 + KEY);
        byte[] prefix = Arrays.copyOfRange(header, 1 + KEY, HEADER);
        return new Opening(new Segments(key, salt, prefix, name), in);
    }

    /** Legge finché può; torna quanti byte ha letto. */
    private static int fill(InputStream in, byte[] into, int from, int to) throws IOException {
        int at = from;
        while (at < to) {
            int n = in.read(into, at, to - at);
            if (n < 0) break;
            at += n;
        }
        return at - from;
    }

    /** La cifratura dei pezzi, uno dopo l'altro. */
    private static final class Segments {

        private final SecretKeySpec key;
        private final byte[] prefix;
        private final Cipher cipher;
        private int index = 0;

        Segments(byte[] master, byte[] salt, byte[] prefix, String name) throws GeneralSecurityException {
            this.prefix = prefix;
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            // HKDF (RFC 5869) con un blocco solo: 32 byte sono proprio l'uscita di SHA-256.
            byte[] prk = hmac(salt, master);
            byte[] info = name.getBytes(StandardCharsets.UTF_8);
            byte[] last = Arrays.copyOf(info, info.length + 1);
            last[info.length] = 1;
            key = new SecretKeySpec(hmac(prk, last), "AES");
        }

        private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data);
        }

        /** Quanto contenuto sta nel prossimo pezzo. */
        int room() {
            return index == 0 ? FIRST : NEXT;
        }

        int run(int mode, boolean last, byte[] in, int length, byte[] out) throws GeneralSecurityException {
            // Il numero del pezzo non deve mai ricominciare: due pezzi con lo stesso nonce si potrebbero leggere.
            if (index == Integer.MAX_VALUE) throw new GeneralSecurityException("troppi pezzi");
            byte[] nonce = ByteBuffer.allocate(12).put(prefix).putInt(index).put((byte) (last ? 1 : 0)).array();
            cipher.init(mode, key, new GCMParameterSpec(TAG * 8, nonce));
            index++;
            return cipher.doFinal(in, 0, length, out);
        }
    }

    private static final class Sealing extends OutputStream {

        private final Segments segments;
        private final OutputStream out;
        private final byte[] plain = new byte[NEXT];
        private final byte[] sealed = new byte[SEGMENT];
        private int length = 0;
        private boolean closed = false;

        Sealing(Segments segments, OutputStream out) {
            this.segments = segments;
            this.out = out;
        }

        @Override
        public void write(int b) throws IOException {
            write(new byte[] { (byte) b }, 0, 1);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            if (closed) throw new IOException("chiuso");
            while (len > 0) {
                // Un pezzo pieno si scrive solo quando ne serve un altro: prima non si sa se è l'ultimo.
                if (length == segments.room()) flushSegment(false);
                int n = Math.min(len, segments.room() - length);
                System.arraycopy(b, off, plain, length, n);
                length += n;
                off += n;
                len -= n;
            }
        }

        private void flushSegment(boolean last) throws IOException {
            try {
                out.write(sealed, 0, segments.run(Cipher.ENCRYPT_MODE, last, plain, length, sealed));
            } catch (GeneralSecurityException e) {
                throw new IOException("cifratura");
            }
            length = 0;
        }

        @Override
        public void close() throws IOException {
            if (closed) return;
            closed = true;
            try (OutputStream end = out) {
                flushSegment(true);
            }
        }
    }

    private static final class Opening extends InputStream {

        private final Segments segments;
        private final InputStream in;
        /** Un byte in più di un pezzo: se arriva, questo pezzo non è l'ultimo. */
        private final byte[] sealed = new byte[SEGMENT + 1];
        private final byte[] plain = new byte[SEGMENT];
        private int ahead = 0;
        private int at = 0;
        private int length = 0;
        private boolean last = false;
        private boolean broken = false;

        Opening(Segments segments, InputStream in) {
            this.segments = segments;
            this.in = in;
        }

        private void next() throws IOException {
            int size = segments.room() + TAG;
            int have = ahead + fill(in, sealed, ahead, size + 1);
            last = have <= size;
            int segment = Math.min(have, size);
            at = 0;
            length = 0;
            broken = true;
            if (segment < TAG) throw new Damaged();
            try {
                length = segments.run(Cipher.DECRYPT_MODE, last, sealed, segment, plain);
            } catch (GeneralSecurityException e) {
                throw new Damaged();
            }
            broken = false;
            ahead = have - segment;
            if (ahead > 0) sealed[0] = sealed[size];
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            // Dopo un pezzo sbagliato non si va avanti: chi riprova non deve ricevere il resto.
            if (broken) throw new Damaged();
            if (len == 0) return 0;
            while (at == length) {
                if (last) return -1;
                next();
            }
            int n = Math.min(len, length - at);
            System.arraycopy(plain, at, b, off, n);
            at += n;
            return n;
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }
}
