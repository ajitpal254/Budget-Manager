package com.maskproof.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/** Colors sampled from the Maskproof logo. */
object Palette {
    val Background = Color(0xFF0A0E17)
    val Cyan = Color(0xFF00E5FF)
    val Violet = Color(0xFFB030FF)
    fun gradient(size: Float = 1000f) = Brush.linearGradient(listOf(Cyan, Violet), Offset.Zero, Offset(size, size))
}

@Composable
fun MaskproofTheme(content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = darkColorScheme(primary = Palette.Cyan, background = Palette.Background, surface = Palette.Background),
    content = content,
)
