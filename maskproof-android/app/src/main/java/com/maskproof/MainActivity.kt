package com.maskproof

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.Crossfade
import androidx.compose.runtime.*
import com.maskproof.ui.AppScreen
import com.maskproof.ui.MaskproofTheme
import com.maskproof.ui.SplashScreen
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Photo shared to Maskproof from another app's share sheet.
        @Suppress("DEPRECATION")
        val shared: Uri? = if (intent?.action == Intent.ACTION_SEND) intent.getParcelableExtra(Intent.EXTRA_STREAM) else null
        setContent {
            MaskproofTheme {
                var splash by remember { mutableStateOf(true) }
                LaunchedEffect(Unit) { delay(1200); splash = false }
                Crossfade(splash, label = "splash") { if (it) SplashScreen() else AppScreen(shared) }
            }
        }
    }
}
