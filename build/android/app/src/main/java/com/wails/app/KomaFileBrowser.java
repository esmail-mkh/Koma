package com.wails.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Log;
import android.webkit.ValueCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Browses a user-granted document tree and exports a selection as local reader input. */
final class KomaFileBrowser {
    static final int CHOOSE_FOLDER_REQUEST = 7005;
    private static final String TAG = "KomaFileBrowser";
    private static final String LIBRARY_URI = "library_uri";
    private static final int READ_PERMISSION = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final String[] COLUMNS = {
            Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE
    };

    private final Activity activity;
    private final ContentResolver resolver;
    private final SharedPreferences preferences;
    private final ValueCallback<String> result;
    private Runnable onPickerCancel;

    KomaFileBrowser(Activity activity, ValueCallback<String> result) {
        this.activity = activity;
        this.resolver = activity.getContentResolver();
        this.preferences = activity.getSharedPreferences("koma_file_browser", Activity.MODE_PRIVATE);
        this.result = result;
    }

    void show() {
        String saved = preferences.getString(LIBRARY_URI, "");
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (permission.isReadPermission() && permission.getUri().toString().equals(saved)) {
                browse(permission.getUri(), null);
                return;
            }
        }
        chooseLibrary(() -> result.onReceiveValue(null));
    }

    private void chooseLibrary(Runnable onCancel) {
        onPickerCancel = onCancel;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(READ_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            activity.startActivityForResult(intent, CHOOSE_FOLDER_REQUEST);
        } catch (RuntimeException error) {
            onPickerCancel = null;
            showError(error, onCancel);
        }
    }

    void onFolderResult(int resultCode, Intent data) {
        Runnable onCancel = onPickerCancel;
        onPickerCancel = null;
        if (onCancel == null) return;
        Uri tree = resultCode == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (tree == null) {
            onCancel.run();
            return;
        }
        if (!ContentResolver.SCHEME_CONTENT.equals(tree.getScheme())) {
            showError(new IOException("Expected a document tree"), onCancel);
            return;
        }
        try {
            DocumentsContract.getTreeDocumentId(tree);
        } catch (IllegalArgumentException error) {
            showError(error, onCancel);
            return;
        }
        try {
            resolver.takePersistableUriPermission(tree, READ_PERMISSION);
            String previous = preferences.getString(LIBRARY_URI, "");
            preferences.edit().putString(LIBRARY_URI, tree.toString()).apply();
            if (!previous.isEmpty() && !previous.equals(tree.toString())) {
                resolver.releasePersistableUriPermission(Uri.parse(previous), READ_PERMISSION);
            }
        } catch (SecurityException error) {
            // A provider can grant access for this session without a persistable grant.
            Log.w(TAG, "Could not update the saved library permission", error);
        }
        browse(tree, null);
    }

    private void browse(Uri tree, Entry folder) {
        Runnable onFailure = folder != null && folder.parent != null
                ? () -> browse(tree, folder.parent)
                : () -> chooseLibrary(() -> result.onReceiveValue(null));
        load(R.string.file_browser_loading, () -> {
            Entry current = folder;
            if (current == null) {
                Uri root = DocumentsContract.buildDocumentUriUsingTree(
                        tree, DocumentsContract.getTreeDocumentId(tree));
                try (Cursor cursor = resolver.query(root, COLUMNS, null, null, null)) {
                    if (cursor == null || !cursor.moveToFirst()) throw new IOException("Library unavailable");
                    current = readEntry(tree, cursor, null);
                }
            }
            Entry selectedFolder = current;
            List<Entry> entries = listChildren(tree, current);
            return () -> showEntries(tree, selectedFolder, entries);
        }, onFailure);
    }

    private List<Entry> listChildren(Uri tree, Entry folder) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
                tree, DocumentsContract.getDocumentId(folder.uri));
        List<Entry> entries = new ArrayList<>();
        try (Cursor cursor = resolver.query(children, COLUMNS, null, null, null)) {
            if (cursor == null) throw new IOException("Folder unavailable");
            while (cursor.moveToNext()) {
                Entry child = readEntry(tree, cursor, folder);
                if (child.directory || isImage(child.name) || isArchive(child.name) || isPdf(child.name)) entries.add(child);
            }
        }
        Collections.sort(entries, (a, b) -> a.directory == b.directory
                ? a.name.compareToIgnoreCase(b.name) : a.directory ? -1 : 1);
        return entries;
    }

    private Entry readEntry(Uri tree, Cursor cursor, Entry parent) {
        Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
        boolean directory = Document.MIME_TYPE_DIR.equals(cursor.getString(2));
        return new Entry(uri, cursor.getString(1), directory, parent);
    }

    private void showEntries(Uri tree, Entry folder, List<Entry> entries) {
        Runnable back = folder.parent == null
                ? () -> result.onReceiveValue(null) : () -> browse(tree, folder.parent);
        AlertDialog.Builder dialog = new AlertDialog.Builder(activity)
                .setTitle(folder.name)
                .setOnCancelListener(ignored -> back.run())
                .setNegativeButton(folder.parent == null ? android.R.string.cancel : R.string.file_browser_up,
                        (ignored, button) -> back.run())
                .setNeutralButton(R.string.file_browser_choose_library,
                        (ignored, button) -> chooseLibrary(() -> browse(tree, folder)));
        if (entries.isEmpty()) {
            dialog.setMessage(R.string.file_browser_empty);
        } else {
            String[] labels = new String[entries.size()];
            for (int i = 0; i < entries.size(); i++) {
                Entry entry = entries.get(i);
                labels[i] = entry.directory ? entry.name + "/" : entry.name;
            }
            dialog.setItems(labels, (ignored, position) -> {
                Entry entry = entries.get(position);
                if (entry.directory) browse(tree, entry);
                else importEntry(tree, entry, folder);
            });
            dialog.setPositiveButton(R.string.file_browser_open_folder,
                    (ignored, button) -> importEntry(tree, folder, folder));
        }
        dialog.show();
    }

    private void importEntry(Uri tree, Entry entry, Entry returnTo) {
        load(R.string.file_browser_opening, () -> {
            // SAF URIs are not filesystem paths. Give the reader a private snapshot.
            File staging = new File(activity.getCacheDir(), "koma-library/" + UUID.randomUUID());
            if (!staging.mkdirs()) throw new IOException("Cannot create import directory");
            File target = outputPath(staging, entry.name);
            try {
                if (entry.directory) copyFolder(tree, entry, target);
                else copyFile(entry, target);
            } catch (Exception error) {
                deleteImport(staging);
                throw error;
            }
            return () -> result.onReceiveValue(target.getAbsolutePath());
        }, () -> browse(tree, returnTo));
    }

    private void copyFolder(Uri tree, Entry folder, File output) throws IOException {
        if (!output.mkdir()) throw new IOException("Cannot create chapter directory");
        boolean copied = false;
        for (Entry child : listChildren(tree, folder)) {
            if (!child.directory) {
                copyFile(child, outputPath(output, child.name));
                copied = true;
                continue;
            }
            // Match the reader's folder loader: immediate subfolders with direct images.
            File chapter = outputPath(output, child.name);
            for (Entry page : listChildren(tree, child)) {
                if (page.directory || !isImage(page.name)) continue;
                if (!chapter.isDirectory() && !chapter.mkdir()) throw new IOException("Cannot create child chapter");
                copyFile(page, outputPath(chapter, page.name));
                copied = true;
            }
        }
        if (!copied) throw new IOException("No supported chapters in the selected folder");
    }

    private void copyFile(Entry entry, File output) throws IOException {
        try (InputStream in = resolver.openInputStream(entry.uri)) {
            if (in == null) throw new IOException("Document unavailable");
            try (FileOutputStream out = new FileOutputStream(output)) {
                byte[] buffer = new byte[64 * 1024];
                int count;
                while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            }
        }
    }

    private static File outputPath(File parent, String displayName) {
        String name = displayName.replace('/', '_').replace('\\', '_').trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "Manga";
        File target = new File(parent, name);
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int suffix = 2; target.exists(); suffix++) {
            target = new File(parent, stem + " (" + suffix + ")" + ext);
        }
        return target;
    }

    private static void deleteImport(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteImport(child);
        if (!file.delete()) Log.w(TAG, "Could not remove an incomplete import");
    }

    private static boolean isImage(String name) {
        return name.toLowerCase(Locale.ROOT).matches(".+\\.(png|jpe?g|webp|gif|bmp|avif)");
    }

    private static boolean isArchive(String name) {
        return name.toLowerCase(Locale.ROOT).matches(".+\\.(zip|cbz|rar|cbr|7z|cb7)");
    }

    private static boolean isPdf(String name) {
        return name.toLowerCase(Locale.ROOT).endsWith(".pdf");
    }

    private interface Load {
        Runnable run() throws Exception;
    }

    private void load(int message, Load work, Runnable onFailure) {
        AlertDialog loading = new AlertDialog.Builder(activity).setMessage(message).setCancelable(false).show();
        new Thread(() -> {
            Runnable done;
            try {
                done = work.run();
            } catch (Exception error) {
                done = () -> showError(error, onFailure);
            }
            Runnable showResult = done;
            activity.runOnUiThread(() -> {
                if (activity.isFinishing() || activity.isDestroyed()) return;
                loading.dismiss();
                showResult.run();
            });
        }, "koma-file-browser").start();
    }

    private void showError(Exception error, Runnable back) {
        Log.w(TAG, "Could not open library selection", error);
        new AlertDialog.Builder(activity)
                .setMessage(R.string.file_browser_error)
                .setPositiveButton(android.R.string.ok, (dialog, button) -> back.run())
                .setOnCancelListener(ignored -> back.run())
                .show();
    }

    private static final class Entry {
        final Uri uri;
        final String name;
        final boolean directory;
        final Entry parent;

        Entry(Uri uri, String name, boolean directory, Entry parent) {
            this.uri = uri;
            this.name = name == null || name.isEmpty() ? "Manga" : name;
            this.directory = directory;
            this.parent = parent;
        }
    }
}
