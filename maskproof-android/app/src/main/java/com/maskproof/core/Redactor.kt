package com.maskproof.core

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import kotlin.math.max

object Redactor {
    /** Burns each region into the pixels of a new bitmap. Never an overlay. */
    fun apply(src: Bitmap, regions: List<Region>): Bitmap {
        val out = src.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(out)
        val black = Paint().apply { color = Color.BLACK; style = Paint.Style.FILL; isAntiAlias = false }
        for (r in regions) {
            if (!r.accepted) continue
            val p = r.rect.toPixels(out.width, out.height)
            val w = p.right - p.left
            val h = p.bottom - p.top
            if (w <= 0 || h <= 0) continue
            if (r.style == RedactStyle.BLACKOUT) {
                canvas.drawRect(p.left.toFloat(), p.top.toFloat(), p.right.toFloat(), p.bottom.toFloat(), black)
                continue
            }
            // shortcut: blur is a heavy down/up-scale, not a true Gaussian; it is strong enough to defeat reading small text, upgrade if a user can recover content.
            val smooth = r.style == RedactStyle.BLUR
            val d = max(12, minOf(w, h) / if (smooth) 3 else 4)
            val crop = Bitmap.createBitmap(out, p.left, p.top, w, h)
            val small = Bitmap.createScaledBitmap(crop, max(1, w / d), max(1, h / d), smooth)
            val big = Bitmap.createScaledBitmap(small, w, h, smooth)
            canvas.drawBitmap(big, p.left.toFloat(), p.top.toFloat(), null)
        }
        return out
    }
}
