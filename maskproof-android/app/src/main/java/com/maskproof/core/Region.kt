package com.maskproof.core

import java.util.UUID
import kotlin.math.ceil
import kotlin.math.floor

enum class RegionKind { MANUAL, FACE, TEXT, BARCODE, PLATE }

enum class RedactStyle { BLACKOUT, PIXELATE, BLUR }

data class PixelRect(val left: Int, val top: Int, val right: Int, val bottom: Int)

/** Rect in 0..1 image coordinates, origin top-left. */
data class NormRect(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    /** Rounds outward so edge pixels are always covered, and clamps to the image. */
    fun toPixels(w: Int, h: Int) = PixelRect(
        floor(left * w).toInt().coerceIn(0, w),
        floor(top * h).toInt().coerceIn(0, h),
        ceil(right * w).toInt().coerceIn(0, w),
        ceil(bottom * h).toInt().coerceIn(0, h),
    )
}

data class Region(
    val rect: NormRect,
    val kind: RegionKind = RegionKind.MANUAL,
    /** Auto-detected regions start unaccepted until the user confirms them (Phase 2). */
    val accepted: Boolean = true,
    val style: RedactStyle = RedactStyle.BLACKOUT,
    val id: String = UUID.randomUUID().toString(),
)
