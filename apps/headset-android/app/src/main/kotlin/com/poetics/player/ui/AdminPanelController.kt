package com.poetics.player.ui

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.Log
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.poetics.player.BuildConfig
import com.poetics.player.PoeticsApp
import com.poetics.player.kiosk.KioskManager
import com.poetics.player.service.HeartbeatService

/**
 * Manages the admin diagnostics panel: View creation, device/connection/playback info,
 * and action buttons (stop playback, unpair).
 */
class AdminPanelController(
    private val activity: UnifiedActivity,
    private val mainViewModel: MainViewModel,
    private val kioskManager: KioskManager,
    private val lobbyUiController: LobbyUiController,
) {

    companion object {
        private const val TAG = "AdminPanelController"
    }

    // ── View factory ────────────────────────────────────────

    fun createAdminPanel(context: Context): View {
        val panelPaddingH = VrGeometry.dp(context, 24)
        val panelPaddingV = VrGeometry.dp(context, 20)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT,
            )
            orientation = LinearLayout.VERTICAL
            setPadding(panelPaddingH, panelPaddingV, panelPaddingH, panelPaddingV)
            background = GradientDrawable().apply {
                cornerRadius = VrGeometry.dp(context, 14).toFloat()
                setColor(Color.argb(230, 16, 20, 36))
                setStroke(VrGeometry.dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            // Header row
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = VrGeometry.dp(context, 16) }

                addView(TextView(context).apply {
                    text = "Admin Panel"
                    setTextColor(Color.WHITE)
                    textSize = 18f
                    setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                })

                addView(TextView(context).apply {
                    text = "✕ Close"
                    setTextColor(Color.argb(180, 200, 210, 230))
                    textSize = 13f
                    setPadding(VrGeometry.dp(context, 12), VrGeometry.dp(context, 6), VrGeometry.dp(context, 12), VrGeometry.dp(context, 6))
                    background = GradientDrawable().apply {
                        cornerRadius = VrGeometry.dp(context, 6).toFloat()
                        setColor(Color.argb(60, 100, 130, 180))
                    }
                    setOnClickListener { activity.dismissAdminPanel() }
                })
            })

            // Diagnostics content (dynamically updated)
            val scrollView = android.widget.ScrollView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1f,
                )
            }
            val contentLayout = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            val app = activity.application as PoeticsApp
            val pm = app.playbackManager

            // Device info
            addSection(contentLayout, context, "Device Info")
            addRow(contentLayout, context, "Model", android.os.Build.MODEL ?: "Unknown")
            addRow(contentLayout, context, "Android", "API ${android.os.Build.VERSION.SDK_INT}")
            addRow(contentLayout, context, "App Version", BuildConfig.VERSION_NAME)
            addRow(contentLayout, context, "Device Owner", if (kioskManager.isDeviceOwner) "Yes ✓" else "No")

            addDivider(contentLayout, context)

            // Connection status
            addSection(contentLayout, context, "Connection")
            addRow(contentLayout, context, "Realtime", lobbyUiController.lobbyConnectionStatus)
            val lastErr = HeartbeatService.lastHeartbeatError.value
            addRow(contentLayout, context, "Heartbeat", if (lastErr == null) "OK ✓" else "Error: $lastErr")

            addDivider(contentLayout, context)

            // Playback
            addSection(contentLayout, context, "Playback")
            addRow(contentLayout, context, "State", pm.playbackState.value.wireValue)
            addRow(contentLayout, context, "Video", pm.currentVideoFileName.value ?: "None")

            addDivider(contentLayout, context)

            // Actions
            addSection(contentLayout, context, "Actions")

            // Action buttons row
            contentLayout.addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { topMargin = VrGeometry.dp(context, 12) }

                addView(actionButton(context, "Stop Playback", Color.argb(255, 255, 196, 64), Color.argb(255, 10, 12, 22)).apply {
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = VrGeometry.dp(context, 8)
                    }
                    setOnClickListener {
                        pm.stop()
                        activity.dismissAdminPanel()
                    }
                })

                addView(actionButton(context, "Unpair", Color.argb(255, 236, 87, 87), Color.WHITE).apply {
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    setOnClickListener {
                        mainViewModel.handleUnpair()
                        activity.dismissAdminPanel()
                        activity.switchToPairingFromAdmin()
                    }
                })
            })

            scrollView.addView(contentLayout)
            addView(scrollView)
        }
    }

    // ── Section builders ────────────────────────────────────

    private fun addSection(parent: LinearLayout, context: Context, title: String) {
        parent.addView(TextView(context).apply {
            text = title
            setTextColor(Color.argb(255, 75, 135, 230))
            textSize = 13f
            setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = VrGeometry.dp(context, 6) }
        })
    }

    private fun addRow(parent: LinearLayout, context: Context, label: String, value: String) {
        parent.addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = VrGeometry.dp(context, 3) }

            addView(TextView(context).apply {
                text = label
                setTextColor(Color.argb(150, 200, 210, 230))
                textSize = 11f
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.4f)
            })
            addView(TextView(context).apply {
                text = value
                setTextColor(Color.WHITE)
                textSize = 11f
                setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
                gravity = Gravity.END
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.6f)
            })
        })
    }

    private fun addDivider(parent: LinearLayout, context: Context) {
        parent.addView(View(context).apply {
            setBackgroundColor(Color.argb(40, 130, 198, 255))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                VrGeometry.dp(context, 1),
            ).apply {
                topMargin = VrGeometry.dp(context, 10)
                bottomMargin = VrGeometry.dp(context, 10)
            }
        })
    }

    private fun actionButton(context: Context, label: String, bgColor: Int, textColor: Int): TextView {
        return TextView(context).apply {
            text = label
            setTextColor(textColor)
            textSize = 13f
            setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
            gravity = Gravity.CENTER
            setPadding(VrGeometry.dp(context, 20), VrGeometry.dp(context, 10), VrGeometry.dp(context, 20), VrGeometry.dp(context, 10))
            background = GradientDrawable().apply {
                cornerRadius = VrGeometry.dp(context, 6).toFloat()
                setColor(bgColor)
            }
        }
    }
}
