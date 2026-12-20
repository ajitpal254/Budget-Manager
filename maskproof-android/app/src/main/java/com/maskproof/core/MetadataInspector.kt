package com.maskproof.core

import androidx.exifinterface.media.ExifInterface
import java.io.InputStream

object MetadataInspector {
    // shortcut: checks common EXIF tags and the thumbnail only, not raw XMP packets; add a byte scan in Phase 4.
    private val tags = listOf(
        ExifInterface.TAG_GPS_LATITUDE, ExifInterface.TAG_GPS_LONGITUDE, ExifInterface.TAG_GPS_ALTITUDE,
        ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_SOFTWARE,
        ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_DATETIME_DIGITIZED,
        ExifInterface.TAG_USER_COMMENT, ExifInterface.TAG_ARTIST, ExifInterface.TAG_COPYRIGHT,
        ExifInterface.TAG_IMAGE_DESCRIPTION, ExifInterface.TAG_BODY_SERIAL_NUMBER,
        ExifInterface.TAG_CAMERA_OWNER_NAME, ExifInterface.TAG_IMAGE_UNIQUE_ID,
    )

    /** Names of sensitive metadata fields found in the image stream. */
    fun inspect(stream: InputStream): List<String> {
        val exif = ExifInterface(stream)
        val found = tags.filter { exif.getAttribute(it) != null }.toMutableList()
        if (exif.hasThumbnail()) found += "Thumbnail"
        return found
    }
}
