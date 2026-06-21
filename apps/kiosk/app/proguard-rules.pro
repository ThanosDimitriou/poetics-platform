# Poetics Kiosk ProGuard Rules

# Keep Kotlin serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Keep Compose
-dontwarn androidx.compose.**

# Media3
-dontwarn androidx.media3.**

# Meta Spatial SDK
-dontwarn com.meta.spatial.**
-dontwarn horizonos.**
-keep class com.meta.spatial.** { *; }

# OkHttp / R8
-dontwarn org.openjsse.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
