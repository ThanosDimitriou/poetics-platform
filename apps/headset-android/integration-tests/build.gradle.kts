plugins {
    kotlin("jvm")
    alias(libs.plugins.kotlin.serialization)
    application
}

application {
    mainClass.set("com.poetics.player.integration.LiveMonitorKt")
}

tasks.named<JavaExec>("run") {
    standardInput = System.`in`
}

dependencies {
    // Supabase (using BOM and explicit modules)
    implementation(platform(libs.supabase.bom))
    implementation(libs.supabase.auth)
    implementation(libs.supabase.realtime)
    implementation(libs.supabase.functions)

    // Ktor (for Edge Function HTTP operations)
    implementation(libs.ktor.client.cio)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.json)

    // Serialization & Coroutines
    implementation(libs.serialization.json)
    implementation(libs.coroutines.core)
    testImplementation(libs.coroutines.test)

    // Testing
    testImplementation(libs.junit5.api)
    testRuntimeOnly(libs.junit5.engine)
}

tasks.test {
    useJUnitPlatform()

    // Prevent any single test from hanging the suite (e.g., expired tokens, unreachable backend)
    systemProperty("junit.jupiter.execution.timeout.default", "60s")

    testLogging {
        events("started", "passed", "skipped", "failed", "standard_out", "standard_error")
        showStandardStreams = true
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        showCauses = true
        showStackTraces = true
    }
}
