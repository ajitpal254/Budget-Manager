package com.maskproof.core

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri

object ImageLoader {
    // shortcut: full-resolution decode, a very large photo (50 MP+) can run out of memory; add downsampling in Phase 5.
    /** ImageDecoder applies EXIF orientation to the pixels, so the export needs no orientation tag. */
    fun load(cr: ContentResolver, uri: Uri): Bitmap =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(cr, uri)) { d, _, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
}
