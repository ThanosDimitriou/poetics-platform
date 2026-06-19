plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.meta.spatial.plugin)
}

android {
    namespace = "com.poetics.player"
    // compileSdk 36 is required by transitive dependency androidx.browser:browser:1.10.0.
    // targetSdk remains 35 — the app does not use API-36-only runtime behaviors.
    compileSdk = 36

    defaultConfig {
        applicationId = "com.poetics.player"
        minSdk = 32
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
        manifestPlaceholders["appLabel"] = "Poetics Player"
    }

    // ── Environment flavors ─────────────────────────────────
    // local  → Supabase running on the developer's machine (LAN)
    // prod   → Production Supabase project (dwgifesmojknuwjgdxgc)
    flavorDimensions += "environment"
    productFlavors {
        create("local") {
            dimension = "environment"
            applicationIdSuffix = ".local"
            versionNameSuffix = "-local"
            manifestPlaceholders["appLabel"] = "Poetics Local"
            // When using ADB USB: adb reverse tcp:54321 tcp:54321
            // When using WiFi LAN: change to your Mac's IP (e.g. http://192.168.x.x:54321)
            buildConfigField("String", "SUPABASE_URL", "\"http://127.0.0.1:54321\"")
            buildConfigField("String", "SUPABASE_ANON_KEY", "\"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0\"")
        }
        create("prod") {
            dimension = "environment"
            isDefault = true
            buildConfigField(
                "String", "SUPABASE_URL",
                "\"https://dwgifesmojknuwjgdxgc.supabase.co\""
            )
            buildConfigField(
                "String", "SUPABASE_ANON_KEY",
                "\"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
                "eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR3Z2lmZXNtb2prbnV3amdkeGdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE2ODk1MzAsImV4cCI6MjA5NzI2NTUzMH0." +
                "PxbofTfAAk3j9e80_w4NZ6grzgQGm75T2ShsN7ESXu0\""
            )
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".lobby"
            isMinifyEnabled = false
            manifestPlaceholders["appLabel"] = "Poetics Player Lobby"
            versionNameSuffix = "-lobby"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }


    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.all {
            it.useJUnitPlatform()
            it.maxHeapSize = "1g"
        }
        unitTests {
            isReturnDefaultValues = true
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // Compose BOM
    val composeBom = platform(libs.compose.bom)
    implementation(composeBom)
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.foundation)
    debugImplementation(libs.compose.ui.tooling)

    // AndroidX
    implementation(libs.core.ktx)
    implementation(libs.activity.compose)

    // Lifecycle
    implementation(libs.lifecycle.runtime.ktx)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.service)

    // Navigation
    implementation(libs.navigation.compose)

    // Media3 / ExoPlayer
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)
    implementation(libs.media3.common)

    // Supabase
    val supabaseBom = platform(libs.supabase.bom)
    implementation(supabaseBom)
    implementation(libs.supabase.auth)
    implementation(libs.supabase.realtime)
    implementation(libs.supabase.functions)

    // Ktor (HTTP engine for Supabase client)
    implementation(libs.ktor.client.cio)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.json)

    // Kotlin Serialization
    implementation(libs.serialization.json)

    // Coroutines
    implementation(libs.coroutines.core)
    implementation(libs.coroutines.android)

    // DataStore
    implementation(libs.datastore.preferences)

    // Tink (encryption for secure storage)
    implementation(libs.tink.android)

    // Meta Spatial SDK (immersive 360° video)
    implementation(libs.meta.spatial.sdk)
    implementation(libs.meta.spatial.sdk.toolkit)
    implementation(libs.meta.spatial.sdk.vr)

    // Testing
    testImplementation(libs.junit5.api)
    testRuntimeOnly(libs.junit5.engine)
    testImplementation(libs.mockk)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.turbine)
}
