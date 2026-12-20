package com.maskproof.ui

import android.graphics.Bitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.maskproof.core.ImageLoader
import com.maskproof.core.MetadataInspector

@Composable
fun AppScreen() {
    val ctx = LocalContext.current
    var bitmap by remember { mutableStateOf<Bitmap?>(null) }
    var had by remember { mutableStateOf<List<String>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        try {
            val bmp = ImageLoader.load(ctx.contentResolver, uri)
            had = ctx.contentResolver.openInputStream(uri)!!.use { MetadataInspector.inspect(it) }
            bitmap = bmp
            error = null
        } catch (e: Exception) {
            error = "Could not read that photo. Try another one."
        }
    }
    val pick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }

    val bmp = bitmap
    if (bmp == null) HomeScreen(pick, error) else EditorScreen(bmp, had) { bitmap = null }
}
