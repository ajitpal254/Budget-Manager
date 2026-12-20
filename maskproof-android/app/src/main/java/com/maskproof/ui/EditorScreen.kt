package com.maskproof.ui

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import com.maskproof.core.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

private const val PREVIEW_MAX = 1600

@Composable
fun EditorScreen(bitmap: Bitmap, originalHad: List<String>, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var model by remember(bitmap) { mutableStateOf(RedactionModel()) }
    var style by remember { mutableStateOf(RedactStyle.BLACKOUT) }
    var drag by remember { mutableStateOf<Pair<Offset, Offset>?>(null) }
    var message by remember(bitmap) { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    // Preview is a downscaled copy run through the same Redactor, so what you see is what exports.
    val small = remember(bitmap) { downscale(bitmap, PREVIEW_MAX) }
    val preview by produceState(small, small, model.regions) {
        value = withContext(Dispatchers.Default) { Redactor.apply(small, model.regions) }
    }

    Column(
        Modifier.fillMaxSize().background(Palette.Background).systemBarsPadding().padding(horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClose) { Text("← New photo") }
            Spacer(Modifier.weight(1f))
            Text("${model.regions.size} covered", color = Color.White.copy(alpha = 0.7f), fontSize = 13.sp)
        }
        Text(
            if (model.regions.isEmpty()) "Drag on the photo to cover something private."
            else "Drag to cover more. Tap a box to remove it.",
            color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Medium,
        )
        Spacer(Modifier.height(8.dp))

        // The overlay box has the image's exact aspect ratio, so normalized coordinates map 1:1.
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            Box(Modifier.aspectRatio(bitmap.width.toFloat() / bitmap.height)) {
                Image(preview.asImageBitmap(), "Photo preview", Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
                Canvas(
                    Modifier.fillMaxSize()
                        .pointerInput(Unit) {
                            detectTapGestures { o ->
                                val x = o.x / size.width; val y = o.y / size.height
                                model.regions.lastOrNull { x in it.rect.left..it.rect.right && y in it.rect.top..it.rect.bottom }
                                    ?.let { model = model.remove(it.id) }
                            }
                        }
                        // Custom drag so the box starts at the finger-down point, not after touch slop;
                        // otherwise the first ~20px of every drag would stay uncovered.
                        .pointerInput(Unit) {
                            awaitEachGesture {
                                val down = awaitFirstDown(requireUnconsumed = false)
                                drag = down.position to down.position
                                while (true) {
                                    val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                                    if (!c.pressed) break
                                    drag = down.position to c.position
                                    c.consume()
                                }
                                drag?.let { (a, b) ->
                                    val w = size.width.toFloat(); val h = size.height.toFloat()
                                    val r = NormRect(
                                        (minOf(a.x, b.x) / w).coerceIn(0f, 1f), (minOf(a.y, b.y) / h).coerceIn(0f, 1f),
                                        (maxOf(a.x, b.x) / w).coerceIn(0f, 1f), (maxOf(a.y, b.y) / h).coerceIn(0f, 1f),
                                    )
                                    if (r.right - r.left > 0.01f && r.bottom - r.top > 0.01f) model = model.add(Region(r, style = style))
                                }
                                drag = null
                            }
                        },
                ) {
                    model.regions.forEach {
                        drawRect(Palette.Cyan, Offset(it.rect.left * size.width, it.rect.top * size.height),
                            Size((it.rect.right - it.rect.left) * size.width, (it.rect.bottom - it.rect.top) * size.height),
                            style = Stroke(2f))
                    }
                    drag?.let { (a, b) ->
                        drawRect(Palette.Violet, Offset(minOf(a.x, b.x), minOf(a.y, b.y)),
                            Size(kotlin.math.abs(a.x - b.x), kotlin.math.abs(a.y - b.y)), style = Stroke(4f))
                    }
                }
            }
        }

        Spacer(Modifier.height(8.dp))
        Text("Style", color = Color.White.copy(alpha = 0.7f), fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(RedactStyle.BLACKOUT to "Blackout", RedactStyle.PIXELATE to "Pixelate", RedactStyle.BLUR to "Blur").forEach { (s, label) ->
                FilterChip(style == s, { style = s }, { Text(label) })
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton({ model = model.undo() }, Modifier.weight(1f), enabled = model.canUndo) { Text("Undo") }
            OutlinedButton({ model = model.redo() }, Modifier.weight(1f), enabled = model.canRedo) { Text("Redo") }
            OutlinedButton({ model = RedactionModel() }, Modifier.weight(1f), enabled = model.regions.isNotEmpty()) { Text("Clear") }
        }
        Spacer(Modifier.height(8.dp))
        Button(
            {
                busy = true
                scope.launch {
                    message = withContext(Dispatchers.Default) { export(ctx, bitmap, model.regions) }
                    busy = false
                }
            },
            Modifier.fillMaxWidth().height(54.dp), enabled = !busy && model.regions.isNotEmpty(),
            colors = ButtonDefaults.buttonColors(containerColor = Palette.Cyan, contentColor = Color.Black),
        ) { Text(if (busy) "Exporting…" else "Export & share", fontSize = 17.sp, fontWeight = FontWeight.Bold) }
        val hidden = friendly(originalHad)
        Text(
            message ?: if (hidden.isEmpty()) "Export removes hidden photo data and re-checks the file."
            else "This photo contains hidden data (${hidden.joinToString()}). Export removes it.",
            color = Color.White.copy(alpha = 0.75f), fontSize = 12.sp, modifier = Modifier.padding(vertical = 8.dp),
        )
    }
}

private fun downscale(src: Bitmap, max: Int): Bitmap {
    val m = maxOf(src.width, src.height)
    if (m <= max) return src
    val f = max.toFloat() / m
    return Bitmap.createScaledBitmap(src, (src.width * f).toInt(), (src.height * f).toInt(), true)
}

private fun friendly(found: List<String>): List<String> = found.map {
    when {
        it.startsWith("GPS") -> "location"
        it == "Make" || it == "Model" -> "camera model"
        it.startsWith("DateTime") -> "date and time"
        it == "Thumbnail" -> "thumbnail"
        else -> "other details"
    }
}.distinct()

/** Redact, encode, re-check the file for metadata, then open the share sheet. Returns a status message. */
private fun export(ctx: Context, src: Bitmap, regions: List<Region>): String {
    val file = File(ctx.cacheDir, "exports/maskproof-${UUID.randomUUID()}.jpg")
    try {
        Exporter.exportJpeg(Redactor.apply(src, regions), file)
        // Phase 4 replaces this with the full verifier; for now confirm metadata is gone.
        val left = file.inputStream().use { MetadataInspector.inspect(it) }
        if (left.isNotEmpty()) { file.delete(); return "Blocked: hidden data remains (${left.joinToString()}). Not shared." }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "image/jpeg"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        ctx.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "✓ Exported. Check passed: no hidden data found in the file."
    } catch (e: Exception) {
        return "Export failed: ${e.message}"
    }
}
