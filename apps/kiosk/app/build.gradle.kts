plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.meta.spatial.plugin)
}

// Permanent release signing key. Every release MUST use the same key, or headsets
// refuse the update and need an uninstall, which wipes the video folder
// (/sdcard/Android/media/com.poetics.kiosk/), settings and play counts.
// Locally: set in ~/.gradle/gradle.properties. CI: ORG_GRADLE_PROJECT_* env vars
// filled from the KIOSK_* GitHub secrets. Keep a backup in the team password manager.
val kioskKeystoreFile = providers.gradleProperty("KIOSK_KEYSTORE_FILE").orNull
val kioskKeystorePassword = providers.gradleProperty("KIOSK_KEYSTORE_PASSWORD").orNull
val kioskKeyAlias = providers.gradleProperty("KIOSK_KEY_ALIAS").orNull ?: "poetics-kiosk"
val hasReleaseKey = !kioskKeystoreFile.isNullOrBlank() &&
    !kioskKeystorePassword.isNullOrBlank() &&
    file(kioskKeystoreFile).isFile

android {
    namespace = "com.poetics.kiosk"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.poetics.kiosk"
        minSdk = 32
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        // CI sets these (run number + semantic version). AGP ignores the
        // android.injected.version.* properties on command-line builds.
        providers.gradleProperty("KIOSK_VERSION_CODE").orNull?.let { versionCode = it.toInt() }
        providers.gradleProperty("KIOSK_VERSION_NAME").orNull?.let { versionName = it }
        manifestPlaceholders["appLabel"] = "Poetics Kiosk"
    }

    signingConfigs {
        create("release") {
            if (hasReleaseKey) {
                storeFile = file(kioskKeystoreFile!!)
                storePassword = kioskKeystorePassword
                keyAlias = kioskKeyAlias
                keyPassword = kioskKeystorePassword // PKCS12: key password = store password
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = if (hasReleaseKey) signingConfigs["release"] else null
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
            manifestPlaceholders["appLabel"] = "Poetics Kiosk"
            versionNameSuffix = "-debug"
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

    // Media3 / ExoPlayer
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)
    implementation(libs.media3.common)

    // Kotlin Serialization
    implementation(libs.serialization.json)

    // Coroutines
    implementation(libs.coroutines.core)
    implementation(libs.coroutines.android)

    // Meta Spatial SDK (immersive 360° video)
    implementation(libs.meta.spatial.sdk)
    implementation(libs.meta.spatial.sdk.toolkit)
    implementation(libs.meta.spatial.sdk.vr)

    // DataStore
    implementation(libs.datastore.preferences)

    // Testing
    testImplementation(libs.junit5.api)
    testRuntimeOnly(libs.junit5.engine)
    testImplementation(libs.mockk)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.turbine)
}

// Never produce a release APK without the permanent key (an unsigned or
// throwaway-signed build could not update installed headsets).
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    val keyPresent = hasReleaseKey
    doFirst {
        if (!keyPresent) {
            throw GradleException(
                "Kiosk release signing key not configured. Set KIOSK_KEYSTORE_FILE, " +
                    "KIOSK_KEYSTORE_PASSWORD and KIOSK_KEY_ALIAS (see apps/kiosk/app/build.gradle.kts)."
            )
        }
    }
}
