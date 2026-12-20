package com.maskproof

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.Crossfade
import androidx.compose.runtime.*
import com.maskproof.ui.EditorScreen
import com.maskproof.ui.MaskproofTheme
import com.maskproof.ui.SplashScreen
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaskproofTheme {
                var splash by remember { mutableStateOf(true) }
                LaunchedEffect(Unit) { delay(1200); splash = false }
                Crossfade(splash, label = "splash") { if (it) SplashScreen() else EditorScreen() }
            }
        }
    }
}
