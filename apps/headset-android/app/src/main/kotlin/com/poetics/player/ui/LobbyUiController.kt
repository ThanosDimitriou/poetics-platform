package com.poetics.player.ui

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.poetics.player.R
import com.poetics.player.realtime.ConnectionState
import com.poetics.player.service.HeartbeatService

/**
 * Manages the lobby status panel UI: View creation, data binding,
 * lobby environment rendering, and connection status display.
 */
class LobbyUiController(
    private val activity: UnifiedActivity,
) {

    companion object {
        private const val TAG = "LobbyUiController"
        const val STATUS_POLLING = "Polling mode"
        const val STATUS_CONNECTING = "Connecting"
        const val STATUS_LIVE = "Live connected"

        fun connectionStatusText(realtimeState: ConnectionState): String {
            return when (realtimeState) {
                ConnectionState.CONNECTED -> STATUS_LIVE
                ConnectionState.CONNECTING -> STATUS_CONNECTING
                ConnectionState.DISCONNECTED, ConnectionState.UNAVAILABLE -> STATUS_POLLING
            }
        }
    }

    // ── Panel views ─────────────────────────────────────────

    private var statusHeadlineText: TextView? = null
    private var statusPodText: TextView? = null
    private var statusConnectionDot: View? = null
    private var statusConnectionText: TextView? = null

    // ── Lobby data ──────────────────────────────────────────

    var lobbyPodId: String? = null
    var lobbyConnectionStatus: String = STATUS_POLLING
        private set
    var lobbyKioskExperienceName: String? = null
        private set

    // ── View factory ────────────────────────────────────────

    fun createStatusPanel(context: Context): View {
        Log.i(TAG, "createStatusPanel() — factory called by SDK")
        val panelPaddingHorizontal = VrGeometry.dp(context, 30)
        val panelPaddingVertical = VrGeometry.dp(context, 24)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(panelPaddingHorizontal, panelPaddingVertical, panelPaddingHorizontal, panelPaddingVertical)
            background = GradientDrawable().apply {
                cornerRadius = VrGeometry.dp(context, 18).toFloat()
                colors = intArrayOf(
                    Color.argb(77, 6, 8, 14),
                    Color.argb(70, 14, 18, 34),
                )
                orientation = GradientDrawable.Orientation.TOP_BOTTOM
                setStroke(VrGeometry.dp(context, 1), Color.argb(72, 130, 198, 255))
            }
            // Long-press anywhere on the status card opens the admin diagnostics panel
            // (mirrors IdleScreen.onLongPressAdmin in the 2D flow).
            isClickable = true
            isLongClickable = true
            setOnLongClickListener {
                activity.toggleAdminPanel()
                true
            }

            addView(ImageView(context).apply {
                setImageResource(R.drawable.poetics_logo)
                adjustViewBounds = true
                scaleType = ImageView.ScaleType.FIT_CENTER
                alpha = 0.96f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    VrGeometry.dp(context, 104),
                ).apply {
                    bottomMargin = VrGeometry.dp(context, 22)
                }
            })
            addView(statusTextView(context, 18f, Color.WHITE, Typeface.BOLD).apply {
                statusHeadlineText = this
                setShadowLayer(10f, 0f, 2f, Color.BLACK)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = VrGeometry.dp(context, 14)
                }
            })

            statusPodText = statusTextView(context, 11f, Color.argb(210, 232, 236, 244))
            statusConnectionText = statusTextView(context, 12f, Color.argb(232, 120, 188, 255)).apply {
                gravity = Gravity.CENTER_VERTICAL
                textAlignment = View.TEXT_ALIGNMENT_VIEW_START
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            addView(statusPodText)
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = VrGeometry.dp(context, 5)
                }
                addView(View(context).apply {
                    statusConnectionDot = this
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(Color.argb(255, 255, 196, 64))
                    }
                    layoutParams = LinearLayout.LayoutParams(VrGeometry.dp(context, 10), VrGeometry.dp(context, 10)).apply {
                        marginEnd = VrGeometry.dp(context, 8)
                    }
                })
                addView(statusConnectionText)
            })
            updateStatusPanel()
        }
    }

    // ── Data updates ────────────────────────────────────────

    fun updateLobbyData(realtimeState: ConnectionState) {
        lobbyConnectionStatus = connectionStatusText(realtimeState)
        lobbyKioskExperienceName = HeartbeatService.lastKiosk.value?.takeIf { it.enabled }?.experienceName
    }

    fun updateStatusPanel() {
        val experienceName = lobbyKioskExperienceName?.takeIf { it.isNotBlank() }
        statusHeadlineText?.visibility = if (experienceName == null) View.GONE else View.VISIBLE
        statusHeadlineText?.text = experienceName?.let { "Kiosk: \"$it\"" } ?: ""

        statusPodText?.text = "Pod ${lobbyPodId?.take(8) ?: "unknown"}"
        statusConnectionText?.text = lobbyConnectionStatus
        (statusConnectionDot?.background as? GradientDrawable)?.setColor(connectionStatusColor())
    }

    fun currentStatusPanelHeightM(): Float {
        return if (lobbyKioskExperienceName?.isNotBlank() == true) {
            UnifiedActivity.STATUS_PANEL_HEIGHT_WITH_HEADLINE_M
        } else {
            UnifiedActivity.STATUS_PANEL_HEIGHT_M
        }
    }

    // ── Lobby environment rendering ─────────────────────────

    fun drawLobbyEnvironment(surface: Surface) {
        runCatching {
            val bitmap = BitmapFactory.decodeResource(activity.resources, R.drawable.lobby_v2)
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
            Log.e(TAG, "Failed to draw lobby environment", error)
        }
    }

    // ── Private helpers ─────────────────────────────────────

    private fun connectionStatusColor(): Int {
        return when (lobbyConnectionStatus) {
            STATUS_LIVE -> Color.argb(255, 72, 201, 126)
            STATUS_CONNECTING -> Color.argb(255, 255, 196, 64)
            else -> Color.argb(255, 236, 87, 87)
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
                bottomMargin = VrGeometry.dp(context, 5)
            }
        }
    }
}
