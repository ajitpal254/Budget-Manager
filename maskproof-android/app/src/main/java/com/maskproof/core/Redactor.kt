package com.maskproof.core

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint

object Redactor {
    /** Burns opaque black into the pixels of a new bitmap. Never an overlay. */
    fun blackout(src: Bitmap, regions: List<Region>): Bitmap {
        val out = src.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(out)
        val paint = Paint().apply { color = Color.BLACK; style = Paint.Style.FILL; isAntiAlias = false }
        for (r in regions) {
            if (!r.accepted) continue
            val p = r.rect.toPixels(out.width, out.height)
            canvas.drawRect(p.left.toFloat(), p.top.toFloat(), p.right.toFloat(), p.bottom.toFloat(), paint)
        }
        return out
    }
}
