package com.wails.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;

import java.util.ArrayList;

/**
 * Translucent intent trampoline that receives external VIEW / SEND / SEND_MULTIPLE
 * requests ("Open with" / Share from apps like Telegram) and forwards them into
 * MainActivity's own persistent singleTask stack without inheriting caller task
 * affinity, FLAG_ACTIVITY_NO_HISTORY, FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS, or
 * ephemeral document-task flags.
 */
public class OpenIntentActivity extends Activity {
    private static final String TAG = "KomaOpenIntent";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Intent incoming = getIntent();
        if (incoming != null) {
            Intent target = buildCleanMainIntent(incoming);
            try {
                startActivity(target);
            } catch (Exception e) {
                Log.e(TAG, "Failed to forward incoming document intent to MainActivity", e);
            }
        }

        finish();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overridePendingTransition(0, 0);
        }
    }

    private Intent buildCleanMainIntent(Intent incoming) {
        Intent target = new Intent(this, MainActivity.class);
        target.setAction(incoming.getAction());

        Uri data = incoming.getData();
        String type = incoming.getType();
        if (data != null && type != null) {
            target.setDataAndType(data, type);
        } else if (data != null) {
            target.setData(data);
        } else if (type != null) {
            target.setType(type);
        }

        if (incoming.getExtras() != null) {
            target.putExtras(incoming.getExtras());
        }

        ClipData clipData = incoming.getClipData();
        if (clipData == null) {
            clipData = buildClipDataFromIntent(incoming, data);
        }
        if (clipData != null) {
            target.setClipData(clipData);
        }

        target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return target;
    }

    @SuppressWarnings("deprecation")
    private static ClipData buildClipDataFromIntent(Intent incoming, Uri data) {
        String action = incoming.getAction();
        if (Intent.ACTION_VIEW.equals(action) && data != null) {
            return ClipData.newRawUri(null, data);
        }
        if (Intent.ACTION_SEND.equals(action)) {
            Uri stream = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                    : incoming.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream != null) {
                return ClipData.newRawUri(null, stream);
            }
        }
        if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> streams = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                    : incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (streams != null && !streams.isEmpty()) {
                ClipData clip = null;
                for (Uri uri : streams) {
                    if (uri == null) continue;
                    if (clip == null) {
                        clip = ClipData.newRawUri(null, uri);
                    } else {
                        clip.addItem(new ClipData.Item(uri));
                    }
                }
                return clip;
            }
        }
        return null;
    }
}
