plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

fun Project.stringProperty(name: String, fallback: String): String {
    return findProperty(name)?.toString() ?: fallback
}

android {
    namespace = "com.poetics.player"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.poetics.player"
        minSdk = 32
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "environment"
    productFlavors {
        create("local") {
            dimension = "environment"
            buildConfigField("String", "SUPABASE_URL", "\"${project.stringProperty("POETICS_SUPABASE_URL_LOCAL", "https://local.supabase.test")}\"")
            buildConfigField("String", "SUPABASE_ANON_KEY", "\"${project.stringProperty("POETICS_SUPABASE_KEY_LOCAL", "sb_publishable_local_replace_me")}\"")
        }
        create("staging") {
            dimension = "environment"
            buildConfigField("String", "SUPABASE_URL", "\"${project.stringProperty("POETICS_SUPABASE_URL_STAGING", "https://staging.supabase.test")}\"")
            buildConfigField("String", "SUPABASE_ANON_KEY", "\"${project.stringProperty("POETICS_SUPABASE_KEY_STAGING", "sb_publishable_staging_replace_me")}\"")
        }
        create("prod") {
            dimension = "environment"
            buildConfigField("String", "SUPABASE_URL", "\"${project.stringProperty("POETICS_SUPABASE_URL_PROD", "https://prod.supabase.test")}\"")
            buildConfigField("String", "SUPABASE_ANON_KEY", "\"${project.stringProperty("POETICS_SUPABASE_KEY_PROD", "sb_publishable_prod_replace_me")}\"")
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.all {
            it.useJUnitPlatform()
        }
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.foundation)
    debugImplementation(libs.compose.ui.tooling)

    implementation(libs.core.ktx)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.runtime.ktx)
    implementation(libs.lifecycle.service)
    implementation(libs.navigation.compose)

    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)

    implementation(platform(libs.supabase.bom))
    implementation(libs.supabase.auth)
    implementation(libs.supabase.realtime)
    implementation(libs.supabase.functions)

    implementation(libs.ktor.client.cio)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.json)
    implementation(libs.serialization.json)

    implementation(libs.coroutines.core)
    implementation(libs.coroutines.android)
    implementation(libs.datastore.preferences)
    implementation(libs.tink.android)

    testImplementation(libs.junit5.api)
    testRuntimeOnly(libs.junit5.engine)
}