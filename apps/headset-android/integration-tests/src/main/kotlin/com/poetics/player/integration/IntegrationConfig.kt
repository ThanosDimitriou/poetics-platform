package com.poetics.player.integration

import java.io.File
import java.net.URI
import java.util.Properties

object IntegrationConfig {
    private val properties = Properties()

    init {
        // Find the .env file in the current directory or the parent directory
        val userDir = System.getProperty("user.dir") ?: "."
        var envFile = File(userDir, ".env")
        if (!envFile.exists()) {
            envFile = File(File(userDir).parentFile, ".env")
        }

        if (envFile.exists()) {
            envFile.forEachLine { line ->
                val trimmed = line.trim()
                if (trimmed.isNotEmpty() && !trimmed.startsWith("#") && trimmed.contains("=")) {
                    val index = trimmed.indexOf('=')
                    val key = trimmed.substring(0, index).trim()
                    val value = trimmed.substring(index + 1).trim()
                    properties.setProperty(key, value)
                }
            }
        }
    }

    private fun getEnvOrProp(key: String): String? {
        return System.getenv(key) ?: properties.getProperty(key)
    }

    val supabaseUrl: String by lazy {
        requireLoopbackUrl(getEnvOrProp("SUPABASE_URL") ?: "http://127.0.0.1:54321")
    }

    internal fun requireLoopbackUrl(value: String): String {
        val uri = URI(value)
        require(uri.scheme in setOf("http", "https") &&
            uri.host in setOf("127.0.0.1", "localhost", "[::1]") &&
            uri.userInfo == null && uri.query == null && uri.fragment == null &&
            (uri.path.isNullOrEmpty() || uri.path == "/")) {
            "Android integration tests require a loopback SUPABASE_URL; remote backends are prohibited"
        }
        return value.trimEnd('/')
    }

    val supabaseAnonKey: String by lazy {
        getEnvOrProp("SUPABASE_ANON_KEY") ?: ""
    }

    val operatorEmail: String by lazy {
        getEnvOrProp("POETICS_OPERATOR_EMAIL") ?: ""
    }

    val operatorPassword: String by lazy {
        getEnvOrProp("POETICS_OPERATOR_PASSWORD") ?: ""
    }

    val pairCode: String? by lazy {
        getEnvOrProp("POETICS_TEST_PAIR_CODE")?.takeIf { it.isNotBlank() }
    }

    fun hasRequiredCredentials(): Boolean {
        return supabaseAnonKey.isNotBlank() && operatorEmail.isNotBlank() && operatorPassword.isNotBlank()
    }
}
