# Poetics VR Player ProGuard Rules

# Keep Kotlin serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Keep all serializable classes in our package
-keep,includedescriptorclasses class com.poetics.player.**$$serializer { *; }
-keepclassmembers class com.poetics.player.** {
    *** Companion;
}
-keepclasseswithmembers class com.poetics.player.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Ktor
-keep class io.ktor.** { *; }
-dontwarn io.ktor.**

# Supabase
-keep class io.github.jan.supabase.** { *; }
-dontwarn io.github.jan.supabase.**

# Tink
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**

# ExoPlayer / Media3
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# Meta Spatial SDK — keep all classes so JNI native method registration works
-keep class com.meta.spatial.** { *; }
-dontwarn com.meta.spatial.**

# Meta Spatial SDK optional platform classes
-dontwarn horizonos.app.container.TaskContainer
-dontwarn horizonos.app.container.TaskContainerManager$TaskContainerCallback
-dontwarn horizonos.app.container.TaskContainerManager
-dontwarn vros.os.VrosBuild

# OkHttp optional platform classes (BouncyCastle, Conscrypt, OpenJSSE)
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
