package com.poetics.player.network

import com.poetics.player.Constants
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.realtime.Realtime
import io.github.jan.supabase.realtime.realtime
import io.github.jan.supabase.logging.LogLevel
import io.ktor.client.engine.cio.CIO

/**
 * Singleton Supabase client configured with Auth + Realtime plugins.
 * The anon key is the project's publishable key — safe to bake into the APK.
 */
object SupabaseProvider {

    val client: SupabaseClient by lazy {
        createSupabaseClient(
            supabaseUrl = Constants.SUPABASE_URL,
            supabaseKey = Constants.SUPABASE_ANON_KEY,
        ) {
            httpEngine = CIO.create()
            defaultLogLevel = LogLevel.DEBUG
            defaultLoggingFactory = { _ ->
                object : io.github.jan.supabase.logging.SupabaseLoggingProcessor {
                    override fun isEnabled(logLevel: LogLevel): Boolean = true
                    override fun processLog(logLevel: LogLevel, tag: String, throwable: Throwable?, message: String) {
                        val fullTag = "Supabase:$tag"
                        if (throwable != null) {
                            android.util.Log.e(fullTag, message, throwable)
                        } else {
                            android.util.Log.d(fullTag, message)
                        }
                    }
                }
            }
            install(Auth) {
                // We manage sessions manually (importSession from stored tokens)
                autoLoadFromStorage = false
                autoSaveToStorage = false
            }
            install(Realtime)
        }
    }

    val auth get() = client.auth
    val realtime get() = client.realtime
}
