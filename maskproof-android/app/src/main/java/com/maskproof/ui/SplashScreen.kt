package com.maskproof.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun SplashScreen() {
    Column(
        Modifier.fillMaxSize().background(Palette.Background).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.weight(1f))
        CameraMark(150.dp)
        Spacer(Modifier.height(18.dp))
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(color = Color.White)) { append("Mask") }
                withStyle(SpanStyle(color = Palette.Cyan)) { append("proof") }
            },
            fontSize = 44.sp, fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.height(10.dp))
        Text("ON-DEVICE PHOTO REDACTION", color = Color.White.copy(alpha = 0.7f), fontSize = 13.sp, letterSpacing = 2.sp)
        Spacer(Modifier.weight(1f))
        Column(
            Modifier
                .background(Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp))
                .border(1.dp, Palette.gradient(600f), RoundedCornerShape(16.dp))
                .padding(horizontal = 20.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("100% ON-DEVICE · NO CLOUD · NO TELEMETRY", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Text("Zero data collected · Hard-wired privacy", color = Color.White.copy(alpha = 0.6f), fontSize = 11.sp)
        }
    }
}
