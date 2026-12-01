package com.wails.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Log;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Manages persisted SAF library folders and cancelable staged imports for the in-app React UI.
 */
final class KomaLibraryManager {
    static final int ADD_LIBRARY_ROOT_REQUEST = 7006;

    private static final String TAG = "KomaLibraryManager";
    private static final String PREFS_NAME = "koma_file_browser";
    private static final String KEY_LEGACY_ROOT = "library_uri";
    private static final String KEY_LIBRARY_ROOTS = "library_roots";
    private static final int READ_PERMISSION = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final String[] LIST_COLUMNS = {
            Document.COLUMN_DOCUMENT_ID,
            Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE
    };

    private final Activity activity;
    private final ContentResolver resolver;
    private final SharedPreferences preferences;
    private final WailsBridge bridge;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private volatile AtomicBoolean activeCancelFlag;

    KomaLibraryManager(Activity activity, WailsBridge bridge) {
        this.activity = activity;
        this.resolver = activity.getContentResolver();
        this.preferences = activity.getSharedPreferences(PREFS_NAME, Activity.MODE_PRIVATE);
        this.bridge = bridge;
    }

    /** Returns persisted granted SAF roots as a JSON array [{uri, name, docId}]. */
    synchronized String getRootsJson() {
        List<UriPermission> granted = resolver.getPersistedUriPermissions();
        Map<String, Boolean> readGrants = new LinkedHashMap<>();
        for (UriPermission perm : granted) {
            if (perm.isReadPermission()) {
                readGrants.put(perm.getUri().toString(), Boolean.TRUE);
            }
        }

        List<RootRecord> saved = loadSavedRootsLocked();
        List<RootRecord> valid = new ArrayList<>();
        boolean dirty = false;

        for (RootRecord rec : saved) {
            if (readGrants.containsKey(rec.uri)) {
                valid.add(rec);
            } else {
                dirty = true;
            }
        }

        // Migrate legacy single library URI if present and granted.
        String legacyUri = preferences.getString(KEY_LEGACY_ROOT, "");
        if (legacyUri != null && !legacyUri.isEmpty() && readGrants.containsKey(legacyUri)) {
            boolean alreadySaved = false;
            for (RootRecord rec : valid) {
                if (rec.uri.equals(legacyUri)) {
                    alreadySaved = true;
                    break;
                }
            }
            if (!alreadySaved) {
                Uri tree = Uri.parse(legacyUri);
                valid.add(new RootRecord(legacyUri, inferTreeDisplayName(tree), safeTreeDocId(tree)));
                dirty = true;
            }
        }

        if (dirty) {
            saveRootsLocked(valid);
        }

        return serializeRoots(valid).toString();
    }

    /** Opens Android's SAF folder picker to add a persistent library directory. */
    void requestAddRoot() {
        activity.runOnUiThread(() -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(READ_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            try {
                activity.startActivityForResult(intent, ADD_LIBRARY_ROOT_REQUEST);
            } catch (RuntimeException err) {
                Log.w(TAG, "Failed to open SAF folder picker", err);
                emitErrorEvent("koma:library-error", activity.getString(R.string.file_browser_error));
            }
        });
    }

    void onAddRootResult(int resultCode, @Nullable Intent data) {
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            return;
        }
        final Uri tree = data.getData();
        if (!ContentResolver.SCHEME_CONTENT.equals(tree.getScheme())) {
            emitErrorEvent("koma:library-error", activity.getString(R.string.file_browser_error));
            return;
        }

        final String rootDocId;
        try {
            rootDocId = DocumentsContract.getTreeDocumentId(tree);
        } catch (IllegalArgumentException err) {
            emitErrorEvent("koma:library-error", activity.getString(R.string.file_browser_error));
            return;
        }

        try {
            resolver.takePersistableUriPermission(tree, READ_PERMISSION);
        } catch (SecurityException err) {
            Log.w(TAG, "Could not take persistable URI permission", err);
        }

        executor.execute(() -> {
            String displayName = queryRootDisplayName(tree, rootDocId);
            String uriStr = tree.toString();

            synchronized (this) {
                List<RootRecord> current = loadSavedRootsLocked();
                List<RootRecord> next = new ArrayList<>();
                for (RootRecord rec : current) {
                    if (!rec.uri.equals(uriStr)) {
                        next.add(rec);
                    }
                }
                next.add(0, new RootRecord(uriStr, displayName, rootDocId));
                saveRootsLocked(next);
                preferences.edit().putString(KEY_LEGACY_ROOT, uriStr).apply();
            }

            try {
                String updatedJson = getRootsJson();
                JSONObject added = new JSONObject()
                        .put("uri", uriStr)
                        .put("name", displayName)
                        .put("docId", rootDocId);
                if (bridge != null && bridge.isInitialized()) {
                    bridge.emitEvent("koma:library-roots", updatedJson);
                    bridge.emitEvent("koma:library-root-added", added.toString());
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed to emit library root event", e);
            }
        });
    }

    synchronized String removeRoot(String treeUriStr) {
        if (treeUriStr == null || treeUriStr.isEmpty()) {
            return getRootsJson();
        }
        List<RootRecord> current = loadSavedRootsLocked();
        List<RootRecord> next = new ArrayList<>();
        for (RootRecord rec : current) {
            if (!rec.uri.equals(treeUriStr)) {
                next.add(rec);
            }
        }
        saveRootsLocked(next);

        String legacy = preferences.getString(KEY_LEGACY_ROOT, "");
        if (treeUriStr.equals(legacy)) {
            preferences.edit().remove(KEY_LEGACY_ROOT).apply();
        }

        try {
            resolver.releasePersistableUriPermission(Uri.parse(treeUriStr), READ_PERMISSION);
        } catch (Exception ignored) {
        }

        String updated = getRootsJson();
        if (bridge != null && bridge.isInitialized()) {
            bridge.emitEvent("koma:library-roots", updated);
        }
        return updated;
    }

    void listEntriesAsync(final String requestId, final String treeUriStr, @Nullable final String rawDocId) {
        executor.execute(() -> {
            JSONObject payload = new JSONObject();
            try {
                payload.put("requestId", requestId != null ? requestId : "");
                payload.put("treeUri", treeUriStr != null ? treeUriStr : "");

                Uri treeUri = Uri.parse(treeUriStr);
                String targetDocId = (rawDocId == null || rawDocId.trim().isEmpty())
                        ? DocumentsContract.getTreeDocumentId(treeUri)
                        : rawDocId.trim();
                payload.put("docId", targetDocId);

                Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, targetDocId);
                List<DirEntry> entries = new ArrayList<>();
                try (Cursor cursor = resolver.query(childrenUri, LIST_COLUMNS, null, null, null)) {
                    if (cursor == null) {
                        throw new IOException("Folder unavailable");
                    }
                    while (cursor.moveToNext()) {
                        String childId = cursor.getString(0);
                        String childName = cursor.getString(1);
                        String mime = cursor.getString(2);
                        long sizeBytes = cursor.isNull(3) ? 0L : Math.max(0L, cursor.getLong(3));

                        boolean isDir = Document.MIME_TYPE_DIR.equals(mime);
                        if (!isDir && !isArchive(childName) && !isImage(childName) && !isPdf(childName)) {
                            continue;
                        }
                        entries.add(new DirEntry(childId, childName, isDir, sizeBytes));
                    }
                }

                Collections.sort(entries, (a, b) -> {
                    if (a.directory != b.directory) {
                        return a.directory ? -1 : 1;
                    }
                    return naturalCompare(a.name, b.name);
                });

                JSONArray arr = new JSONArray();
                for (DirEntry entry : entries) {
                    arr.put(new JSONObject()
                            .put("docId", entry.docId)
                            .put("name", entry.name)
                            .put("isDir", entry.directory)
                            .put("ext", entry.directory ? "" : fileExtension(entry.name))
                            .put("sizeBytes", entry.sizeBytes));
                }
                payload.put("entries", arr);
            } catch (Exception err) {
                Log.w(TAG, "listEntriesAsync failed", err);
                try {
                    payload.put("error", activity.getString(R.string.file_browser_error));
                } catch (Exception ignored) {
                }
            }

            if (bridge != null && bridge.isInitialized()) {
                bridge.emitEvent("koma:library-entries", payload.toString());
            }
        });
    }

    void importEntryAsync(
            final String requestId,
            final String treeUriStr,
            @Nullable final String rawDocId,
            @Nullable final String displayName,
            final boolean isDirectory
    ) {
        final AtomicBoolean cancelFlag = new AtomicBoolean(false);
        this.activeCancelFlag = cancelFlag;

        executor.execute(() -> {
            File staging = new File(activity.getCacheDir(), "koma-library/" + UUID.randomUUID());
            JSONObject donePayload = new JSONObject();
            try {
                donePayload.put("requestId", requestId != null ? requestId : "");

                Uri treeUri = Uri.parse(treeUriStr);
                String targetDocId = (rawDocId == null || rawDocId.trim().isEmpty())
                        ? DocumentsContract.getTreeDocumentId(treeUri)
                        : rawDocId.trim();
                String cleanName = sanitizeDisplayName(displayName);

                if (!staging.mkdirs()) {
                    throw new IOException("Cannot create import directory");
                }
                File target = uniqueOutputPath(staging, cleanName);

                ProgressTracker tracker = new ProgressTracker(requestId != null ? requestId : "", cleanName);
                if (isDirectory) {
                    copyFolderTree(treeUri, targetDocId, target, cancelFlag, tracker);
                } else {
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, targetDocId);
                    long knownSize = queryDocumentSize(docUri);
                    tracker.addTotalBytes(knownSize);
                    tracker.emit(true);
                    copyDocumentFile(docUri, target, cancelFlag, tracker);
                }
                tracker.emit(true);
                donePayload.put("path", target.getAbsolutePath());
            } catch (ImportCancelledException cancelled) {
                deleteRecursive(staging);
                try {
                    donePayload.put("cancelled", true);
                } catch (Exception ignored) {
                }
            } catch (Exception err) {
                Log.w(TAG, "importEntryAsync failed", err);
                deleteRecursive(staging);
                try {
                    donePayload.put("error", activity.getString(R.string.file_browser_error));
                } catch (Exception ignored) {
                }
            } finally {
                if (this.activeCancelFlag == cancelFlag) {
                    this.activeCancelFlag = null;
                }
            }

            if (bridge != null && bridge.isInitialized()) {
                bridge.emitEvent("koma:library-import-done", donePayload.toString());
            }
        });
    }

    void cancelImport() {
        AtomicBoolean flag = this.activeCancelFlag;
        if (flag != null) {
            flag.set(true);
        }
    }

    private void copyFolderTree(
            Uri treeUri,
            String folderDocId,
            File outputDir,
            AtomicBoolean cancelFlag,
            ProgressTracker tracker
    ) throws IOException, ImportCancelledException {
        if (cancelFlag.get()) {
            throw new ImportCancelledException();
        }
        if (!outputDir.mkdir()) {
            throw new IOException("Cannot create chapter directory");
        }

        List<DirEntry> children = queryChildren(treeUri, folderDocId);
        List<CopyTask> queue = new ArrayList<>();
        long estimatedTotal = 0L;

        for (DirEntry child : children) {
            if (!child.directory) {
                queue.add(new CopyTask(child.uri, uniqueOutputPath(outputDir, child.name), null));
                estimatedTotal += child.sizeBytes;
            } else {
                File childDir = uniqueOutputPath(outputDir, child.name);
                for (DirEntry page : queryChildren(treeUri, child.docId)) {
                    if (page.directory || !isImage(page.name)) {
                        continue;
                    }
                    queue.add(new CopyTask(page.uri, new File(childDir, sanitizeDisplayName(page.name)), childDir));
                    estimatedTotal += page.sizeBytes;
                }
            }
        }

        if (queue.isEmpty()) {
            throw new IOException("No supported chapters or pages found in folder");
        }

        tracker.setTotalFiles(queue.size());
        tracker.addTotalBytes(estimatedTotal);
        tracker.emit(true);

        for (CopyTask task : queue) {
            if (cancelFlag.get()) {
                throw new ImportCancelledException();
            }
            if (task.ensureParentDir != null && !task.ensureParentDir.isDirectory()) {
                if (!task.ensureParentDir.mkdirs()) {
                    throw new IOException("Cannot create subfolder");
                }
            }
            File dest = task.destFile.exists()
                    ? uniqueOutputPath(task.destFile.getParentFile(), task.destFile.getName())
                    : task.destFile;
            copyDocumentFile(task.uri, dest, cancelFlag, tracker);
            tracker.incrementFilesCopied();
        }
    }

    private List<DirEntry> queryChildren(Uri treeUri, String parentDocId) throws IOException {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        List<DirEntry> list = new ArrayList<>();
        try (Cursor cursor = resolver.query(childrenUri, LIST_COLUMNS, null, null, null)) {
            if (cursor == null) {
                throw new IOException("Folder unavailable");
            }
            while (cursor.moveToNext()) {
                String docId = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                long sizeBytes = cursor.isNull(3) ? 0L : Math.max(0L, cursor.getLong(3));
                boolean isDir = Document.MIME_TYPE_DIR.equals(mime);
                if (!isDir && !isImage(name) && !isArchive(name) && !isPdf(name)) {
                    continue;
                }
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                list.add(new DirEntry(docId, docUri, name, isDir, sizeBytes));
            }
        }
        return list;
    }

    private long queryDocumentSize(Uri docUri) {
        try (Cursor cursor = resolver.query(docUri, new String[]{Document.COLUMN_SIZE}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                return Math.max(0L, cursor.getLong(0));
            }
        } catch (Exception ignored) {
        }
        return 0L;
    }

    private void copyDocumentFile(
            Uri docUri,
            File outFile,
            AtomicBoolean cancelFlag,
            ProgressTracker tracker
    ) throws IOException, ImportCancelledException {
        try (InputStream in = resolver.openInputStream(docUri)) {
            if (in == null) {
                throw new IOException("Document unavailable");
            }
            try (FileOutputStream out = new FileOutputStream(outFile)) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (cancelFlag.get()) {
                        throw new ImportCancelledException();
                    }
                    out.write(buffer, 0, n);
                    tracker.addCopiedBytes(n);
                    tracker.emit(false);
                }
            }
        }
    }

    private String queryRootDisplayName(Uri tree, String rootDocId) {
        try {
            Uri rootUri = DocumentsContract.buildDocumentUriUsingTree(tree, rootDocId);
            try (Cursor cursor = resolver.query(
                    rootUri, new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    String name = cursor.getString(0);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return inferTreeDisplayName(tree);
    }

    private static String inferTreeDisplayName(Uri tree) {
        String seg = tree.getLastPathSegment();
        if (seg != null && !seg.trim().isEmpty()) {
            int colon = seg.lastIndexOf(':');
            if (colon >= 0 && colon + 1 < seg.length()) {
                return seg.substring(colon + 1);
            }
            int slash = seg.lastIndexOf('/');
            if (slash >= 0 && slash + 1 < seg.length()) {
                return seg.substring(slash + 1);
            }
            return seg;
        }
        return "Manga Library";
    }

    private static String safeTreeDocId(Uri tree) {
        try {
            return DocumentsContract.getTreeDocumentId(tree);
        } catch (Exception e) {
            return "";
        }
    }

    private List<RootRecord> loadSavedRootsLocked() {
        List<RootRecord> list = new ArrayList<>();
        String raw = preferences.getString(KEY_LIBRARY_ROOTS, "");
        if (raw == null || raw.trim().isEmpty()) {
            return list;
        }
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String uri = obj.optString("uri", "");
                if (uri.isEmpty()) continue;
                String name = obj.optString("name", "Library");
                String docId = obj.optString("docId", "");
                list.add(new RootRecord(uri, name, docId));
            }
        } catch (Exception err) {
            Log.w(TAG, "Failed to parse library_roots", err);
        }
        return list;
    }

    private void saveRootsLocked(List<RootRecord> list) {
        preferences.edit().putString(KEY_LIBRARY_ROOTS, serializeRoots(list).toString()).apply();
    }

    private static JSONArray serializeRoots(List<RootRecord> list) {
        JSONArray arr = new JSONArray();
        for (RootRecord rec : list) {
            try {
                arr.put(new JSONObject()
                        .put("uri", rec.uri)
                        .put("name", rec.name)
                        .put("docId", rec.docId));
            } catch (Exception ignored) {
            }
        }
        return arr;
    }

    private void emitErrorEvent(String name, String message) {
        if (bridge == null || !bridge.isInitialized()) {
            return;
        }
        try {
            bridge.emitEvent(name, new JSONObject().put("error", message).toString());
        } catch (Exception ignored) {
        }
    }

    private final class ProgressTracker {
        private final String requestId;
        private final String label;
        private long copiedBytes = 0L;
        private long totalBytes = 0L;
        private int filesCopied = 0;
        private int totalFiles = 1;
        private long lastEmitMs = 0L;

        ProgressTracker(String requestId, String label) {
            this.requestId = requestId;
            this.label = label;
        }

        void addTotalBytes(long bytes) {
            if (bytes > 0) this.totalBytes += bytes;
        }

        void setTotalFiles(int total) {
            if (total > 0) this.totalFiles = total;
        }

        void addCopiedBytes(long bytes) {
            if (bytes > 0) this.copiedBytes += bytes;
        }

        void incrementFilesCopied() {
            this.filesCopied++;
        }

        void emit(boolean force) {
            if (bridge == null || !bridge.isInitialized()) return;
            long now = SystemClock.uptimeMillis();
            if (!force && now - lastEmitMs < 120L) return;
            lastEmitMs = now;
            try {
                JSONObject obj = new JSONObject()
                        .put("requestId", requestId)
                        .put("copiedBytes", copiedBytes)
                        .put("totalBytes", totalBytes)
                        .put("filesCopied", filesCopied)
                        .put("totalFiles", totalFiles)
                        .put("label", label);
                bridge.emitEvent("koma:import-progress", obj.toString());
            } catch (Exception ignored) {
            }
        }
    }

    static int naturalCompare(String a, String b) {
        String s1 = a != null ? a : "";
        String s2 = b != null ? b : "";
        int i = 0, j = 0;
        while (i < s1.length() && j < s2.length()) {
            char c1 = s1.charAt(i);
            char c2 = s2.charAt(j);
            if (Character.isDigit(c1) && Character.isDigit(c2)) {
                int end1 = i;
                while (end1 < s1.length() && Character.isDigit(s1.charAt(end1))) end1++;
                int end2 = j;
                while (end2 < s2.length() && Character.isDigit(s2.charAt(end2))) end2++;

                int nz1 = i;
                while (nz1 < end1 && s1.charAt(nz1) == '0') nz1++;
                int nz2 = j;
                while (nz2 < end2 && s2.charAt(nz2) == '0') nz2++;

                int len1 = end1 - nz1;
                int len2 = end2 - nz2;
                if (len1 != len2) return Integer.compare(len1, len2);

                for (int k = 0; k < len1; k++) {
                    char d1 = s1.charAt(nz1 + k);
                    char d2 = s2.charAt(nz2 + k);
                    if (d1 != d2) return Character.compare(d1, d2);
                }
                i = end1;
                j = end2;
                continue;
            }
            char lc1 = Character.toLowerCase(c1);
            char lc2 = Character.toLowerCase(c2);
            if (lc1 != lc2) return Character.compare(lc1, lc2);
            i++;
            j++;
        }
        return Integer.compare(s1.length() - i, s2.length() - j);
    }

    private static String sanitizeDisplayName(@Nullable String raw) {
        String name = raw == null ? "Manga" : raw.replace('/', '_').replace('\\', '_').trim();
        if (name.isEmpty() || ".".equals(name) || "..".equals(name)) {
            return "Manga";
        }
        return name;
    }

    private static File uniqueOutputPath(File parent, String displayName) {
        String name = sanitizeDisplayName(displayName);
        File target = new File(parent, name);
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int suffix = 2; target.exists(); suffix++) {
            target = new File(parent, stem + " (" + suffix + ")" + ext);
        }
        return target;
    }

    private static void deleteRecursive(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteRecursive(child);
            }
        }
        if (!file.delete()) {
            Log.w(TAG, "Could not delete temp file: " + file);
        }
    }

    private static String fileExtension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot >= 0 && dot + 1 < name.length()
                ? name.substring(dot + 1).toUpperCase(Locale.ROOT)
                : "";
    }

    private static boolean isImage(@Nullable String name) {
        return name != null && name.toLowerCase(Locale.ROOT).matches(".+\\.(png|jpe?g|webp|gif|bmp|avif)");
    }

    private static boolean isArchive(@Nullable String name) {
        return name != null && name.toLowerCase(Locale.ROOT).matches(".+\\.(zip|cbz|rar|cbr|7z|cb7)");
    }

    private static boolean isPdf(@Nullable String name) {
        return name != null && name.toLowerCase(Locale.ROOT).endsWith(".pdf");
    }

    private static final class RootRecord {
        final String uri;
        final String name;
        final String docId;

        RootRecord(String uri, String name, String docId) {
            this.uri = uri;
            this.name = name;
            this.docId = docId;
        }
    }

    private static final class DirEntry {
        final String docId;
        final Uri uri;
        final String name;
        final boolean directory;
        final long sizeBytes;

        DirEntry(String docId, String name, boolean directory, long sizeBytes) {
            this(docId, null, name, directory, sizeBytes);
        }

        DirEntry(String docId, @Nullable Uri uri, String name, boolean directory, long sizeBytes) {
            this.docId = docId;
            this.uri = uri;
            this.name = name == null || name.isEmpty() ? "Manga" : name;
            this.directory = directory;
            this.sizeBytes = sizeBytes;
        }
    }

    private static final class CopyTask {
        final Uri uri;
        final File destFile;
        @Nullable final File ensureParentDir;

        CopyTask(Uri uri, File destFile, @Nullable File ensureParentDir) {
            this.uri = uri;
            this.destFile = destFile;
            this.ensureParentDir = ensureParentDir;
        }
    }

    private static final class ImportCancelledException extends Exception {
    }
}
