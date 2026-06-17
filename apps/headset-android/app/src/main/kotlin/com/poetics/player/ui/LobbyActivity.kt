package com.poetics.player.ui

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.View
import android.widget.LinearLayout
import android.widget.ImageView
import android.widget.TextView
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector2
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.AppSystemActivity
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MeshCollision
import com.meta.spatial.toolkit.Panel
import com.meta.spatial.toolkit.PanelDimensions
import com.meta.spatial.toolkit.PanelRegistration
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.Transform
import com.meta.spatial.toolkit.UIPanelSettings
import com.meta.spatial.toolkit.VideoSurfacePanelRegistration
import com.meta.spatial.toolkit.ViewPanelRegistration
import com.meta.spatial.toolkit.Visible
import com.meta.spatial.vr.VRFeature
import com.poetics.player.R
import com.poetics.player.playback.IdleLobbyBridge
import com.poetics.player.service.HeartbeatService

/**
 * Passive spatial idle lobby.
 *
 * It renders idle only, watches playback state, and exits as soon as playback or
 * an error state takes over. Playback remains owned by PlaybackManager.
 */
class LobbyActivity : AppSystemActivity() {

    companion object {
        const val EXTRA_POD_ID = "pod_id"
        const val EXTRA_CONNECTION_STATUS = "connection_status"
        const val EXTRA_KIOSK_EXPERIENCE_NAME = "kiosk_experience_name"
        private const val TAG = "LobbyActivity"
        private const val ENVIRONMENT_PANEL_ID = 2001
        private const val STATUS_PANEL_ID = 2002
        private const val SPHERE_RADIUS_M = 300.0f
        private const val TEXTURE_WIDTH = 3840
        private const val TEXTURE_HEIGHT = 1920
        private const val STATUS_PANEL_WIDTH_M = 2.05f
        private const val STATUS_PANEL_HEIGHT_M = 1.00f
        private const val STATUS_PANEL_HEIGHT_WITH_HEADLINE_M = 1.32f
        private const val STATUS_PANEL_DISTANCE_M = 5.70f
        private const val STATUS_PANEL_RISE_M = 0.96f
        private const val PLAYBACK_WATCH_INTERVAL_MS = 500L
        private const val STATUS_UPDATE_INTERVAL_MS = 1000L
    }

    private val handler = Handler(Looper.getMainLooper())
    private var statusPanelEntity: Entity? = null
    private var statusHeadlineText: TextView? = null
    private var statusReadyText: TextView? = null
    private var statusPodText: TextView? = null
    private var statusConnectionDot: View? = null
    private var statusConnectionText: TextView? = null
    private var statusKioskText: TextView? = null
    private var anchoredStatusPose: Pose? = null
    private val lobbyStartedAtMs = System.currentTimeMillis()
    private var podId: String? = null
    private var connectionStatus: String = "Polling mode"
    private var kioskExperienceName: String? = null

    private val playbackWatcher = object : Runnable {
        override fun run() {
            if (IdleLobbyBridge.shouldClose(applicationContext, lobbyStartedAtMs)) {
                Log.i(TAG, "Close requested — leaving idle lobby")
                finish()
                return
            }
            handler.postDelayed(this, PLAYBACK_WATCH_INTERVAL_MS)
        }
    }

    private val statusUpdater = object : Runnable {
        override fun run() {
            applyBridgeStatus()
            updateStatusPanel()
            handler.postDelayed(this, STATUS_UPDATE_INTERVAL_MS)
        }
    }

    override fun registerFeatures(): List<SpatialFeature> = listOf(VRFeature(this))

    override fun registerPanels(): List<PanelRegistration> {
        return listOf(
            VideoSurfacePanelRegistration(
                ENVIRONMENT_PANEL_ID,
                surfaceConsumer = { _, surface -> drawEnvironment(surface) },
                settingsCreator = {
                    MediaPanelSettings(
                        shape = Equirect360ShapeOptions(radius = SPHERE_RADIUS_M),
                        display = PixelDisplayOptions(width = TEXTURE_WIDTH, height = TEXTURE_HEIGHT),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = StereoMode.None,
                            zIndex = -1,
                        ),
                    )
                },
            ),
            ViewPanelRegistration(
                STATUS_PANEL_ID,
                { _, context -> createStatusPanel(context) },
                { UIPanelSettings() },
                { _, _, _ -> updateStatusPanel() },
            ),
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        try {
            super.onCreate(savedInstanceState)
        } catch (e: Exception) {
            // The Meta Spatial SDK can crash during onCreate when:
            // 1. Two VR activities exist in the same process (IllegalStateException)
            // 2. Native data model has a null pointer after inconsistent restart
            //    (RuntimeException wrapping InvocationTargetException with native assert)
            // Finish this instance gracefully instead of crash-looping.
            Log.w(TAG, "Spatial SDK failed during lobby onCreate — finishing this instance", e)
            finish()
            return
        }
        IdleLobbyBridge.registerLobbyProcess(applicationContext)
        readStatusExtras(intent)
        applyBridgeStatus()
        Log.i(TAG, "onCreate — entering spatial idle lobby")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readStatusExtras(intent)
        updateStatusPanel()
    }

    override fun onResume() {
        super.onResume()
        HeartbeatService.signalAppVisible(this)
    }

    override fun onPause() {
        super.onPause()
        if (IdleLobbyBridge.shouldClose(applicationContext, lobbyStartedAtMs)) {
            Log.i(TAG, "Lobby paused while close was already requested")
            if (!isFinishing) finish()
        }
    }

    override fun onSceneReady() {
        super.onSceneReady()
        runCatching {
            Log.i(TAG, "onSceneReady — building idle environment")
            scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)
            scene.setLightingEnvironment(
                ambientColor = Vector3(1.0f),
                sunColor = Vector3(0f, 0f, 0f),
                sunDirection = -Vector3(1.0f, 3.0f, -2.0f),
            )

            Entity.create(
                Panel(ENVIRONMENT_PANEL_ID, MeshCollision.NoCollision),
                Transform(Pose(Vector3(0f, 0f, 0f))),
                Visible(true),
            )

            anchoredStatusPose = anchoredStatusPose ?: initialStatusPose()

            statusPanelEntity = Entity.create(
                Panel(STATUS_PANEL_ID, MeshCollision.NoCollision),
                PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, currentStatusPanelHeightM())),
                Transform(anchoredStatusPose!!),
                Visible(true),
            )

            handler.post(playbackWatcher)
            handler.post(statusUpdater)
        }.onFailure { error ->
            failLobby("Failed to create spatial idle lobby scene", error)
        }
    }
    override fun onDestroy() {
        handler.removeCallbacks(playbackWatcher)
        handler.removeCallbacks(statusUpdater)
        anchoredStatusPose = null
        statusPanelEntity = null
        statusHeadlineText = null
        statusReadyText = null
        statusPodText = null
        statusConnectionDot = null
        statusConnectionText = null
        statusKioskText = null
        IdleLobbyBridge.unregisterLobbyProcess(applicationContext)
        super.onDestroy()
    }

    private fun drawEnvironment(surface: Surface) {
        runCatching {
            val bitmap = BitmapFactory.decodeResource(resources, R.drawable.lobby_v2)
                ?: error("Could not decode lobby_v2")
            val canvas = surface.lockCanvas(null)
            try {
                canvas.drawColor(Color.BLACK)
                canvas.drawBitmap(
                    bitmap,
                    null,
                    Rect(0, 0, canvas.width, canvas.height),
                    Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG),
                )
            } finally {
                surface.unlockCanvasAndPost(canvas)
                bitmap.recycle()
            }
        }.onFailure { error ->
            failLobby("Failed to draw spatial idle lobby environment", error)
        }
    }

    private fun createStatusPanel(context: Context): View {
        val panelPaddingHorizontal = dp(context, 30)
        val panelPaddingVertical = dp(context, 24)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(panelPaddingHorizontal, panelPaddingVertical, panelPaddingHorizontal, panelPaddingVertical)
            isClickable = false
            isFocusable = false
            background = GradientDrawable().apply {
                cornerRadius = dp(context, 18).toFloat()
                colors = intArrayOf(
                    Color.argb(77, 6, 8, 14),
                    Color.argb(70, 14, 18, 34),
                )
                orientation = GradientDrawable.Orientation.TOP_BOTTOM
                setStroke(dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            addView(ImageView(context).apply {
                setImageResource(R.drawable.poetics_logo)
                adjustViewBounds = true
                scaleType = ImageView.ScaleType.FIT_CENTER
                alpha = 0.96f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(context, 104),
                ).apply {
                    bottomMargin = dp(context, 22)
                }
            })
            addView(statusTextView(
                context,
                textSizeSp = 18f,
                color = Color.WHITE,
                typeface = Typeface.BOLD,
            ).apply {
                statusHeadlineText = this
                setShadowLayer(10f, 0f, 2f, Color.BLACK)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(context, 14)
                }
            })

            statusReadyText = statusTextView(context, textSizeSp = 1f, color = Color.TRANSPARENT, typeface = Typeface.NORMAL).apply {
                visibility = View.GONE
            }
            statusPodText = statusTextView(context, textSizeSp = 11f, color = Color.argb(210, 232, 236, 244))
            statusConnectionText = statusTextView(context, textSizeSp = 12f, color = Color.argb(232, 120, 188, 255))
            statusKioskText = statusTextView(context, textSizeSp = 11f, color = Color.argb(188, 232, 236, 244))

            statusConnectionText?.apply {
                gravity = Gravity.CENTER_VERTICAL
                textAlignment = View.TEXT_ALIGNMENT_VIEW_START
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            addView(statusReadyText)
            addView(statusPodText)
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(context, 5)
                }

                addView(View(context).apply {
                    statusConnectionDot = this
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(Color.argb(255, 255, 196, 64))
                    }
                    layoutParams = LinearLayout.LayoutParams(dp(context, 10), dp(context, 10)).apply {
                        marginEnd = dp(context, 8)
                    }
                })

                addView(statusConnectionText)
            })
            addView(statusKioskText)
            updateStatusPanel()
        }
    }

    private fun statusTextView(
        context: Context,
        textSizeSp: Float,
        color: Int,
        typeface: Int = Typeface.NORMAL,
    ): TextView {
        return TextView(context).apply {
            gravity = Gravity.CENTER
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            setTextColor(color)
            setTypeface(Typeface.create("sans-serif", typeface))
            textSize = textSizeSp
            ellipsize = TextUtils.TruncateAt.END
            maxLines = 2
            includeFontPadding = false
            setShadowLayer(4f, 0f, 1f, Color.BLACK)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(context, 5)
            }
        }
    }

    private fun updateStatusPanel() {
        val experienceName = kioskExperienceName?.takeIf { it.isNotBlank() }
        statusHeadlineText?.visibility = if (experienceName == null) View.GONE else View.VISIBLE
        statusHeadlineText?.text = experienceName?.let { "Kiosk: \"$it\"" } ?: ""

        statusReadyText?.visibility = View.GONE
        statusPodText?.text = "Pod ${shortPodId()}"
        statusConnectionText?.text = connectionStatus
        (statusConnectionDot?.background as? GradientDrawable)?.setColor(connectionStatusColor())

        val kioskLine = kioskStatusText()
        statusKioskText?.visibility = if (kioskLine == null) View.GONE else View.VISIBLE
        statusKioskText?.text = kioskLine ?: ""
        statusPanelEntity?.setComponents(
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, currentStatusPanelHeightM())),
            Transform(anchoredStatusPose ?: initialStatusPose()),
            Visible(true),
        )
    }

    private fun currentStatusPanelHeightM(): Float {
        return if (kioskExperienceName?.isNotBlank() == true) {
            STATUS_PANEL_HEIGHT_WITH_HEADLINE_M
        } else {
            STATUS_PANEL_HEIGHT_M
        }
    }

    private fun connectionStatusColor(): Int {
        val normalizedStatus = connectionStatus.lowercase()
        return when {
            "live connected" in normalizedStatus || normalizedStatus == "connected" -> Color.argb(255, 72, 201, 126)
            "connecting" in normalizedStatus -> Color.argb(255, 255, 196, 64)
            else -> Color.argb(255, 236, 87, 87)
        }
    }

    private fun initialStatusPose(): Pose {
        val viewerPose = scene.getViewerPose()
        val panelPosition = viewerPose.t +
            viewerPose.forward().normalize() * STATUS_PANEL_DISTANCE_M +
            viewerPose.up().normalize() * STATUS_PANEL_RISE_M
        return Pose(panelPosition, viewerPose.q)
    }

    private fun readStatusExtras(intent: Intent?) {
        podId = intent?.getStringExtra(EXTRA_POD_ID)
        connectionStatus = intent?.getStringExtra(EXTRA_CONNECTION_STATUS) ?: "Polling mode"
        kioskExperienceName = intent?.getStringExtra(EXTRA_KIOSK_EXPERIENCE_NAME)
    }

    private fun applyBridgeStatus() {
        val status = IdleLobbyBridge.readStatus(applicationContext) ?: return
        podId = status.podId
        connectionStatus = status.connectionStatus
        kioskExperienceName = status.kioskExperienceName
    }

    private fun shortPodId(): String {
        return podId?.take(8) ?: "unknown"
    }

    private fun kioskStatusText(): String? {
        return null
    }

    private fun failLobby(message: String, error: Throwable) {
        Log.e(TAG, "$message; returning to 2D idle fallback", error)
        SpatialLobbyState.markFailed()
        if (!isFinishing) {
            finish()
        }
    }

    private fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density).toInt()
    }
}
