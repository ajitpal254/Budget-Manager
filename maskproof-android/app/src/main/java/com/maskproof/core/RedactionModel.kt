package com.maskproof.core

/** Immutable region list with undo/redo, so Compose state sees every change. Never touches pixels. */
data class RedactionModel(
    val regions: List<Region> = emptyList(),
    private val undoStack: List<List<Region>> = emptyList(),
    private val redoStack: List<List<Region>> = emptyList(),
) {
    val canUndo get() = undoStack.isNotEmpty()
    val canRedo get() = redoStack.isNotEmpty()

    fun add(r: Region) = copy(regions = regions + r, undoStack = undoStack + listOf(regions), redoStack = emptyList())

    fun remove(id: String) =
        copy(regions = regions.filterNot { it.id == id }, undoStack = undoStack + listOf(regions), redoStack = emptyList())

    fun undo() = if (!canUndo) this else
        copy(regions = undoStack.last(), undoStack = undoStack.dropLast(1), redoStack = redoStack + listOf(regions))

    fun redo() = if (!canRedo) this else
        copy(regions = redoStack.last(), redoStack = redoStack.dropLast(1), undoStack = undoStack + listOf(regions))
}
