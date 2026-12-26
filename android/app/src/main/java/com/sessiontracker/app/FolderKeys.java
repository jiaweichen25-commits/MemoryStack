/*
 * La chiave principale dei riservati del backup, sul telefono (spec Backup §9): una sola, chiusa da una chiave del Keystore di Android che non si
 * può estrarre. Quelle appena create, o aperte con la password per un ripristino, stanno solo in memoria finché non si chiede di tenerle.
 */
package com.sessiontracker.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;

final class FolderKeys {

    private static final String STORE = "AndroidKeyStore";
    private static final String ALIAS = "backup-folder";
    private static final String CIPHER = "AES/GCM/NoPadding";

    private final SharedPreferences saved;
    /** Le chiavi aperte, per keyId. */
    private final Map<String, byte[]> open = new HashMap<>();

    FolderKeys(Context context) {
        saved = context.getSharedPreferences("backup-folder-key", Context.MODE_PRIVATE);
    }

    /** Una chiave nuova, in memoria, e il suo lucchetto da mettere nella cartella. */
    KeyLock create(char[] password) throws GeneralSecurityException {
        String keyId = UUID.randomUUID().toString();
        byte[] master = KeyLock.newKey();
        KeyLock lock = KeyLock.close(master, keyId, password);
        open.put(keyId, master);
        return lock;
    }

    void unlock(KeyLock lock, char[] password) throws GeneralSecurityException {
        open.put(lock.keyId, lock.open(password));
    }

    /** La chiave con questo nome; null se il telefono non ce l'ha, o non sa più aprirla (per esempio dopo il passaggio a un telefono nuovo). */
    byte[] get(String keyId) {
        byte[] master = open.get(keyId);
        if (master != null || !keyId.equals(saved.getString("keyId", null))) return master;
        try {
            Key key = store().getKey(ALIAS, null);
            if (key == null) return null;
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(saved.getString("iv", ""), Base64.NO_WRAP)));
            cipher.updateAAD(keyId.getBytes(StandardCharsets.UTF_8));
            master = cipher.doFinal(Base64.decode(saved.getString("key", ""), Base64.NO_WRAP));
            open.put(keyId, master);
            return master;
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            return null;
        }
    }

    /** Tiene sul telefono una chiave aperta, al posto di quella che c'era. Falso se in memoria non c'è. */
    boolean keep(String keyId) throws GeneralSecurityException, IOException {
        byte[] master = get(keyId);
        if (master == null) return false;
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, phoneKey());
        cipher.updateAAD(keyId.getBytes(StandardCharsets.UTF_8));
        byte[] closed = cipher.doFinal(master);
        boolean written = saved
            .edit()
            .putString("keyId", keyId)
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString("key", Base64.encodeToString(closed, Base64.NO_WRAP))
            .commit();
        if (!written) throw new IOException("chiave");
        return true;
    }

    private static KeyStore store() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        return store;
    }

    /** La chiave del Keystore, che si crea la prima volta. */
    private static Key phoneKey() throws GeneralSecurityException, IOException {
        Key key = store().getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }
}
