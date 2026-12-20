package com.maskproof.ui

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.maskproof.core.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

@Composable
fun EditorScreen() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var bitmap by remember { mutableStateOf<Bitmap?>(null) }
    var removed by remember { mutableStateOf<List<String>>(emptyList()) }
    var model by remember { mutableStateOf(RedactionModel()) }
    var drag by remember { mutableStateOf<Pair<Offset, Offset>?>(null) }
    var message by remember { mutableStateOf<String?>(null) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        try {
            bitmap = ImageLoader.load(ctx.contentResolver, uri)
            removed = ctx.contentResolver.openInputStream(uri)!!.use { MetadataInspector.inspect(it) }
            model = RedactionModel()
            message = null
        } catch (e: Exception) {
            message = "Could not read photo"
        }
    }

    Column(Modifier.fillMaxSize().background(Palette.Background).padding(16.dp).systemBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        val bmp = bitmap
        if (bmp == null) {
            Spacer(Modifier.weight(1f))
            Text("Pick a photo to start", color = Color.White)
            Spacer(Modifier.weight(1f))
        } else {
            // The overlay box has the image's exact aspect ratio, so normalized coordinates map 1:1.
            Box(Modifier.weight(1f).aspectRatio(bmp.width.toFloat() / bmp.height, matchHeightConstraintsFirst = true)) {
                Image(bmp.asImageBitmap(), "Photo", Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
                Canvas(
                    Modifier.fillMaxSize().pointerInput(model.regions.size) {
                        detectDragGestures(
                            onDragStart = { drag = it to it },
                            onDrag = { change, _ -> drag = drag?.let { d -> d.first to change.position } },
                            onDragEnd = {
                                drag?.let { (a, b) ->
                                    val w = size.width.toFloat(); val h = size.height.toFloat()
                                    val r = NormRect(
                                        (minOf(a.x, b.x) / w).coerceIn(0f, 1f), (minOf(a.y, b.y) / h).coerceIn(0f, 1f),
                                        (maxOf(a.x, b.x) / w).coerceIn(0f, 1f), (maxOf(a.y, b.y) / h).coerceIn(0f, 1f),
                                    )
                                    if (r.right > r.left && r.bottom > r.top) model = model.add(Region(r))
                                }
                                drag = null
                            },
                            onDragCancel = { drag = null },
                        )
                    },
                ) {
                    model.regions.forEach {
                        drawRect(Color.Black, Offset(it.rect.left * size.width, it.rect.top * size.height),
                            Size((it.rect.right - it.rect.left) * size.width, (it.rect.bottom - it.rect.top) * size.height))
                    }
                    drag?.let { (a, b) ->
                        drawRect(Color.Red, Offset(minOf(a.x, b.x), minOf(a.y, b.y)),
                            Size(kotlin.math.abs(a.x - b.x), kotlin.math.abs(a.y - b.y)), style = Stroke(3f))
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton({ model = model.undo() }, enabled = model.canUndo) { Text("Undo") }
                OutlinedButton({ model = model.redo() }, enabled = model.canRedo) { Text("Redo") }
                Button({
                    scope.launch {
                        message = withContext(Dispatchers.Default) { export(ctx, bmp, model.regions) }
                    }
                }) { Text("Export") }
            }
            if (removed.isNotEmpty()) Text("Original had: ${removed.joinToString()}", color = Color.White, modifier = Modifier.padding(top = 8.dp))
        }
        message?.let { Text(it, color = Color.White, modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(8.dp))
        Button({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Text("Import photo") }
    }
}

/** Redact, encode, re-check the file for metadata, then open the share sheet. Returns a status message. */
private fun export(ctx: Context, src: Bitmap, regions: List<Region>): String {
    val file = File(ctx.cacheDir, "exports/maskproof-${UUID.randomUUID()}.jpg")
    try {
        Exporter.exportJpeg(Redactor.blackout(src, regions), file)
        // Phase 4 replaces this with the full verifier; for now confirm metadata is gone.
        val left = file.inputStream().use { MetadataInspector.inspect(it) }
        if (left.isNotEmpty()) { file.delete(); return "Blocked: metadata remains: ${left.joinToString()}" }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "image/jpeg"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        ctx.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "Exported. Metadata check: clean."
    } catch (e: Exception) {
        return "Export failed: ${e.message}"
    }
}
