package com.maskproof.core

import org.junit.Assert.*
import org.junit.Test

class CoreTest {
    @Test fun rectRoundsOutwardAndClamps() {
        val p = NormRect(0.015f, -0.2f, 0.555f, 1.3f).toPixels(100, 200)
        assertEquals(PixelRect(1, 0, 56, 200), p)
    }

    @Test fun undoRedo() {
        val r = Region(NormRect(0f, 0f, 0.5f, 0.5f))
        var m = RedactionModel().add(r)
        assertEquals(listOf(r), m.regions)
        m = m.undo()
        assertTrue(m.regions.isEmpty())
        assertTrue(m.canRedo)
        m = m.redo()
        assertEquals(listOf(r), m.regions)
    }

    @Test fun newEditClearsRedo() {
        var m = RedactionModel().add(Region(NormRect(0f, 0f, 1f, 1f))).undo()
        m = m.add(Region(NormRect(0f, 0f, 0.1f, 0.1f)))
        assertFalse(m.canRedo)
    }

    @Test fun removeIsUndoable() {
        val r = Region(NormRect(0f, 0f, 1f, 1f))
        val m = RedactionModel().add(r).remove(r.id)
        assertTrue(m.regions.isEmpty())
        assertEquals(listOf(r), m.undo().regions)
    }

    @Test fun regionDefaultsToBlackout() {
        assertEquals(RedactStyle.BLACKOUT, Region(NormRect(0f, 0f, 1f, 1f)).style)
    }
}
