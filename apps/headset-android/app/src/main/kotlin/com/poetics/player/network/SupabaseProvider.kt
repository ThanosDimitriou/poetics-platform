package com.poetics.player.network

import com.poetics.player.Constants
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.realtime.Realtime
import io.github.jan.supabase.realtime.realtime

object SupabaseProvider {
    val client by lazy {
        createSupabaseClient(
            supabaseUrl = Constants.SUPABASE_URL,
            supabaseKey = Constants.SUPABASE_ANON_KEY,
        ) {
            install(Auth) {
                autoLoadFromStorage = false
                autoSaveToStorage = false
            }
            install(Realtime)
        }
    }

    val auth get() = client.auth
    val realtime get() = client.realtime
}