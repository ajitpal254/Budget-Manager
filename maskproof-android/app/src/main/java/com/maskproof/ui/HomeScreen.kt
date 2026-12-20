package com.maskproof.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun HomeScreen(onPick: () -> Unit, error: String?) {
    Column(
        Modifier.fillMaxSize().background(Palette.Background).systemBarsPadding()
            .verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(16.dp))
        CameraMark(110.dp)
        Spacer(Modifier.height(20.dp))
        Text("Hide what's private.\nProve it's gone.", color = Color.White, fontSize = 30.sp,
            fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, lineHeight = 36.sp)
        Spacer(Modifier.height(12.dp))
        Text(
            "Cover faces, ID numbers, card numbers and any text in your photos before you share them. " +
                "Everything happens on your phone.",
            color = Color.White.copy(alpha = 0.75f), fontSize = 16.sp, textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(28.dp))
        Button(
            onPick, Modifier.fillMaxWidth().height(58.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Palette.Cyan, contentColor = Color.Black),
        ) { Text("Choose a photo", fontSize = 18.sp, fontWeight = FontWeight.Bold) }
        error?.let { Text(it, color = Color(0xFFFF6B6B), modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(32.dp))
        Step("1", "Pick a photo", "From your gallery. Nothing is uploaded.")
        Step("2", "Drag over anything private", "Choose blackout, pixelate or blur. Tap a box to remove it.")
        Step("3", "Export and share", "We remove hidden data like location, then re-check the file.")
        Spacer(Modifier.height(24.dp))
        Text(
            "100% on-device · No cloud · No tracking · No internet permission",
            color = Color.White, fontSize = 12.sp, textAlign = TextAlign.Center,
            modifier = Modifier
                .background(Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp))
                .border(1.dp, Palette.gradient(600f), RoundedCornerShape(16.dp))
                .padding(horizontal = 16.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun Step(number: String, title: String, body: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(36.dp).background(Palette.gradient(100f), CircleShape), contentAlignment = Alignment.Center) {
            Text(number, color = Color.Black, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.width(14.dp))
        Column {
            Text(title, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Text(body, color = Color.White.copy(alpha = 0.65f), fontSize = 13.sp)
        }
    }
}
