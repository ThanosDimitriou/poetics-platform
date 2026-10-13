package com.poetics.player.realtime

import com.poetics.player.playback.PlaybackState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonElement

// ═══════════════════════════════════════════════════════════
//  Lightweight fakes for RealtimeManager tests.
//  Hand-written to avoid MockK bytecode generation for heavy
//  Android types (DataStore, ExoPlayer, Tink, etc.).
// ═══════════════════════════════════════════════════════════

/**
 * Fake [SecureStorageReader] — stores values in plain memory.
 */
class FakeSecureStorage : SecureStorageReader, RealtimeSessionStore {
    var deviceToken: String? = "test-device-token"
    var deviceId: String? = "device-123"
    var organizationId: String? = "org-789"
    var podId: String? = "pod-456"
    var rtAccessToken: String? = "access-token"
    var rtRefreshToken: String? = "refresh-token"
    var rtExpiresAt: Long? = System.currentTimeMillis() / 1000 + 3600
    var rtTopic: String? = "pods:org-789"
    var storedRtAccessToken: String? = null
    var storedRtRefreshToken: String? = null
    var storedRtExpiresAt: Long? = null
    var storedRtTopic: String? = null

    override suspend fun getDeviceToken(): String? = deviceToken
    override suspend fun getDeviceId(): String? = deviceId
    override suspend fun getOrganizationId(): String? = organizationId
    override suspend fun getPodId(): String? = podId
    override suspend fun getRtAccessToken(): String? = rtAccessToken
    override suspend fun getRtRefreshToken(): String? = rtRefreshToken
    override suspend fun getRtExpiresAt(): Long? = rtExpiresAt
    override suspend fun getRtTopic(): String? = rtTopic
    override suspend fun hasToken(): Boolean = deviceToken != null

    override suspend fun storeRealtimeSession(
        accessToken: String,
        refreshToken: String,
        expiresAt: Long,
        topic: String,
    ) {
        storedRtAccessToken = accessToken
        storedRtRefreshToken = refreshToken
        storedRtExpiresAt = expiresAt
        storedRtTopic = topic
    }
}

/**
 * Fake [PlaybackStateSource] — exposes mutable flows for test control.
 */
class FakePlaybackStateSource : PlaybackStateSource {
    private val _playbackState = MutableStateFlow(PlaybackState.IDLE)
    override val playbackState: StateFlow<PlaybackState> = _playbackState

    private val _positionSeconds = MutableStateFlow(0)
    override val positionSeconds: StateFlow<Int> = _positionSeconds

    private val _durationSeconds = MutableStateFlow(0)
    override val durationSeconds: StateFlow<Int> = _durationSeconds

    private val _currentExperienceId = MutableStateFlow<String?>(null)
    override val currentExperienceId: StateFlow<String?> = _currentExperienceId

    var subtitleTracks: List<String> = emptyList()

    fun setState(state: PlaybackState) { _playbackState.value = state }
    fun setPosition(seconds: Int) { _positionSeconds.value = seconds }
    fun setDuration(seconds: Int) { _durationSeconds.value = seconds }
    fun setExperienceId(id: String?) { _currentExperienceId.value = id }
    override fun updatePosition() { /* no-op in tests */ }
    override fun reportableSubtitleTracks(): List<String> = subtitleTracks
}

/**
 * Fake [ChannelHandle] that records all calls.
 */
class FakeChannelHandle : ChannelHandle {
    val commandHints = MutableSharedFlow<JsonElement>(extraBufferCapacity = 100)
    val legacyCommands = MutableSharedFlow<JsonElement>(extraBufferCapacity = 100)
    val requestedEvents = mutableListOf<String>()
    var subscribed = false
    var trackCalls = mutableListOf<JsonObject>()
    var broadcastCalls = mutableListOf<Pair<String, JsonObject>>()
    var broadcastError: Exception? = null
    val callOrder = mutableListOf<String>()

    override suspend fun subscribe() {
        callOrder.add("subscribe")
        subscribed = true
    }
    override suspend fun unsubscribe() { subscribed = false }
    override suspend fun track(state: JsonObject) {
        callOrder.add("track")
        trackCalls.add(state)
    }
    override suspend fun broadcast(event: String, payload: JsonObject) {
        callOrder.add("broadcast:$event")
        broadcastCalls.add(event to payload)
        broadcastError?.let { throw it }
    }
    override fun commandFlow(deviceId: String): Flow<CommandHint> = CommandHintWire.subscribe(deviceId) { event ->
        requestedEvents += event
        if (event == "command_hint") commandHints else legacyCommands
    }
}

/**
 * Fake [RealtimeChannelProvider] returning a [FakeChannelHandle].
 */
class FakeChannelProvider(val handle: FakeChannelHandle = FakeChannelHandle()) : RealtimeChannelProvider {
    var importedAccessToken: String? = null
    var importedRefreshToken: String? = null
    var importedExpiresAt: Long? = null
    var realtimeAuthToken: String? = null
    var channelTopic: String? = null
    var presenceKey: String? = null
    var channelCallCount = 0
    var importError: Exception? = null
    var setAuthError: Exception? = null
    var importedSession: RealtimeSessionSnapshot? = null

    override fun channel(topic: String, presenceKey: String): ChannelHandle {
        channelTopic = topic
        this.presenceKey = presenceKey
        channelCallCount++
        return handle
    }

    override suspend fun importSession(accessToken: String, refreshToken: String, expiresAt: Long): RealtimeSessionSnapshot {
        importError?.let { throw it }
        handle.callOrder.add("importSession")
        importedAccessToken = accessToken
        importedRefreshToken = refreshToken
        importedExpiresAt = expiresAt
        return importedSession ?: RealtimeSessionSnapshot(
            accessToken = accessToken,
            refreshToken = refreshToken,
            expiresAt = expiresAt,
        )
    }

    override suspend fun setRealtimeAuth(accessToken: String) {
        setAuthError?.let { throw it }
        handle.callOrder.add("setRealtimeAuth")
        realtimeAuthToken = accessToken
    }
}

/**
 * Fake [BatteryInfoProvider] returning configurable values.
 */
class FakeBatteryInfoProvider(
    var percent: Int? = 75,
    var isCharging: Boolean? = true,
    var temperatureCelsius: Float? = 32.5f,
) : BatteryInfoProvider {
    var callCount = 0

    override fun getBatteryInfo(): BatteryInfo {
        callCount++
        return BatteryInfo(percent, isCharging, temperatureCelsius)
    }
}
