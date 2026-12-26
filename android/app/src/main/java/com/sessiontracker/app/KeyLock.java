/*
 * La chiave principale dei riservati, chiusa dalla password dell'utente (spec Backup §9): PBKDF2-HMAC-SHA256 dalla password, poi AES-256-GCM.
 * Chiusa così può stare nella cartella di backup: senza password non serve a niente. Cambiare password richiude solo lei, non i file.
 * Solo Java, come SealedStream: gira anche fuori da Android.
 */
package com.sessiontracker.app;

import java.nio.CharBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

final class KeyLock {

    /** Il numero di giri consigliato da OWASP per PBKDF2-HMAC-SHA256. */
    static final int ROUNDS = 600_000;
    /** Un indice arriva da fuori: con più giri di così terrebbe occupato il telefono, con meno sarebbe una password debole. */
    private static final int MAX_ROUNDS = 10_000_000;

    final String keyId;
    final int rounds;
    final byte[] salt;
    final byte[] iv;
    /** La chiave principale chiusa, con in coda la sua verifica. */
    final byte[] key;

    KeyLock(String keyId, int rounds, byte[] salt, byte[] iv, byte[] key) {
        this.keyId = keyId;
        this.rounds = rounds;
        this.salt = salt;
        this.iv = iv;
        this.key = key;
    }

    private static byte[] random(int length) {
        byte[] bytes = new byte[length];
        new SecureRandom().nextBytes(bytes);
        return bytes;
    }

    /** Una chiave principale nuova, a caso. */
    static byte[] newKey() {
        return random(32);
    }

    /** Chiude la chiave principale con una password. */
    static KeyLock close(byte[] master, String keyId, char[] password) throws GeneralSecurityException {
        byte[] salt = random(16);
        byte[] iv = random(12);
        return new KeyLock(keyId, ROUNDS, salt, iv, run(Cipher.ENCRYPT_MODE, password, ROUNDS, salt, iv, keyId, master));
    }

    /** Riapre la chiave principale; con la password sbagliata lancia AEADBadTagException. */
    byte[] open(char[] password) throws GeneralSecurityException {
        if (rounds < ROUNDS || rounds > MAX_ROUNDS) throw new IllegalArgumentException("giri");
        return run(Cipher.DECRYPT_MODE, password, rounds, salt, iv, keyId, key);
    }

    private static byte[] run(int mode, char[] password, int rounds, byte[] salt, byte[] iv, String keyId, byte[] data) throws GeneralSecurityException {
        // «é» si può scrivere in due modi: la stessa password deve valere da qualunque tastiera.
        char[] normal = Normalizer.normalize(CharBuffer.wrap(password), Normalizer.Form.NFC).toCharArray();
        PBEKeySpec spec = new PBEKeySpec(normal, salt, rounds, 256);
        byte[] derived = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, new SecretKeySpec(derived, "AES"), new GCMParameterSpec(128, iv));
            cipher.updateAAD(keyId.getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(data);
        } finally {
            spec.clearPassword();
            Arrays.fill(normal, '\0');
            Arrays.fill(derived, (byte) 0);
        }
    }
}
