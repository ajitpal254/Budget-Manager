package com.maskproof.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Logo mark in vector: camera outline with a black redaction bar across the lens. */
@Composable
fun CameraMark(width: Dp = 150.dp) {
    Canvas(Modifier.size(width, width * 0.8f)) {
        val w = size.width
        val h = size.height
        val stroke = Stroke(width = w * 0.045f)
        val g = Palette.gradient(w)
        drawRoundRect(g, Offset(0f, h * 0.22f), Size(w, h * 0.78f), CornerRadius(w * 0.1f), style = stroke)
        drawRoundRect(g, Offset(w * 0.33f, 0f), Size(w * 0.34f, h * 0.24f), CornerRadius(w * 0.04f), style = stroke)
        drawCircle(g, w * 0.21f, Offset(w / 2, h * 0.61f), style = stroke)
        drawRoundRect(Color.Black, Offset(-w * 0.05f, h * 0.51f), Size(w * 1.1f, h * 0.2f), CornerRadius(w * 0.02f))
    }
}
