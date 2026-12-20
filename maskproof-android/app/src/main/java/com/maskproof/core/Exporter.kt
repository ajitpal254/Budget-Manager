package com.maskproof.core

import android.graphics.Bitmap
import java.io.File
import java.io.FileOutputStream

object Exporter {
    /** Bitmap.compress writes pixels only: no EXIF, GPS or XMP from the original is carried over. */
    fun exportJpeg(bmp: Bitmap, file: File, quality: Int = 92) {
        file.parentFile?.mkdirs()
        FileOutputStream(file).use { check(bmp.compress(Bitmap.CompressFormat.JPEG, quality, it)) { "JPEG encode failed" } }
    }
}
