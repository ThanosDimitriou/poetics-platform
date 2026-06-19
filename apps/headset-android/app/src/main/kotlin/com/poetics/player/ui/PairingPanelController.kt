package com.poetics.player.ui

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.Log
import android.view.Gravity
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.poetics.player.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * Manages the VR pairing panel: View creation, input handling,
 * pairing flow orchestration, and ADB intent pairing support.
 */
class PairingPanelController(
    private val activity: UnifiedActivity,
    private val mainViewModel: MainViewModel,
    private val activityScope: CoroutineScope,
) {

    companion object {
        private const val TAG = "PairingPanelController"
    }

    private var pairingCodeInput: android.widget.EditText? = null
    private var pairingStatusText: TextView? = null
    private var pairingButton: TextView? = null
    private var pairingJob: Job? = null

    // ── View factory ────────────────────────────────────────

    fun createPairingPanel(context: Context): View {
        Log.i(TAG, "createPairingPanel() — factory called by SDK")
        val panelPaddingH = VrGeometry.dp(context, 40)
        val panelPaddingV = VrGeometry.dp(context, 32)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT,
            )
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(panelPaddingH, panelPaddingV, panelPaddingH, panelPaddingV)
            background = GradientDrawable().apply {
                cornerRadius = VrGeometry.dp(context, 18).toFloat()
                colors = intArrayOf(
                    Color.argb(220, 10, 12, 22),
                    Color.argb(200, 14, 18, 34),
                )
                orientation = GradientDrawable.Orientation.TOP_BOTTOM
                setStroke(VrGeometry.dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            // Logo
            addView(ImageView(context).apply {
                setImageResource(R.drawable.poetics_logo)
                adjustViewBounds = true
                scaleType = ImageView.ScaleType.FIT_CENTER
                alpha = 0.96f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    VrGeometry.dp(context, 80),
                ).apply {
                    bottomMargin = VrGeometry.dp(context, 28)
                }
            })

            // Heading
            addView(TextView(context).apply {
                text = "Enter Pair Code"
                setTextColor(Color.WHITE)
                textSize = 22f
                setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = VrGeometry.dp(context, 8) }
            })

            // Subtitle
            addView(TextView(context).apply {
                text = "Enter the 6-digit code shown on the operator dashboard"
                setTextColor(Color.argb(180, 200, 210, 230))
                textSize = 13f
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = VrGeometry.dp(context, 24) }
            })

            // Code input (EditText — triggers Quest system keyboard on tap)
            addView(android.widget.EditText(context).apply {
                pairingCodeInput = this
                hint = "000000"
                setHintTextColor(Color.argb(80, 200, 210, 230))
                setTextColor(Color.WHITE)
                textSize = 28f
                setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
                gravity = Gravity.CENTER
                letterSpacing = 0.3f
                inputType = android.text.InputType.TYPE_CLASS_NUMBER
                filters = arrayOf(android.text.InputFilter.LengthFilter(6))
                isFocusable = true
                isFocusableInTouchMode = true
                setBackgroundColor(Color.TRANSPARENT)
                setPadding(VrGeometry.dp(context, 16), VrGeometry.dp(context, 12), VrGeometry.dp(context, 16), VrGeometry.dp(context, 12))
                background = GradientDrawable().apply {
                    cornerRadius = VrGeometry.dp(context, 10).toFloat()
                    setColor(Color.argb(50, 130, 198, 255))
                    setStroke(VrGeometry.dp(context, 1), Color.argb(100, 130, 198, 255))
                }
                layoutParams = LinearLayout.LayoutParams(
                    VrGeometry.dp(context, 260),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    bottomMargin = VrGeometry.dp(context, 24)
                }

                // Explicitly show/hide the system keyboard on focus change
                setOnFocusChangeListener { v, hasFocus ->
                    val imm = context.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
                    if (hasFocus) {
                        Log.i(TAG, "EditText focused — requesting keyboard")
                        imm.showSoftInput(v, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
                    } else {
                        imm.hideSoftInputFromWindow(v.windowToken, 0)
                    }
                }
                // Also trigger on click as a fallback
                setOnClickListener { v ->
                    val imm = context.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
                    Log.i(TAG, "EditText clicked — requesting keyboard")
                    v.requestFocus()
                    imm.showSoftInput(v, android.view.inputmethod.InputMethodManager.SHOW_FORCED)
                }

                // Auto-submit when 6 digits entered
                addTextChangedListener(object : android.text.TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: android.text.Editable?) {
                        if (s?.length == 6) {
                            performPairing()
                        }
                    }
                })
            })

            // Status / error text
            addView(TextView(context).apply {
                pairingStatusText = this
                text = ""
                setTextColor(Color.argb(255, 236, 87, 87))
                textSize = 12f
                gravity = Gravity.CENTER
                visibility = View.GONE
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = VrGeometry.dp(context, 16) }
            })

            // Pair button
            addView(TextView(context).apply {
                pairingButton = this
                text = "Pair Device"
                setTextColor(Color.argb(255, 10, 12, 22))
                textSize = 16f
                setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                gravity = Gravity.CENTER
                setPadding(VrGeometry.dp(context, 32), VrGeometry.dp(context, 14), VrGeometry.dp(context, 32), VrGeometry.dp(context, 14))
                background = GradientDrawable().apply {
                    cornerRadius = VrGeometry.dp(context, 8).toFloat()
                    setColor(Color.argb(255, 75, 135, 230))
                }
                layoutParams = LinearLayout.LayoutParams(
                    VrGeometry.dp(context, 200),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { gravity = Gravity.CENTER_HORIZONTAL }
                setOnClickListener { performPairing() }
            })
        }
    }

    // ── Pairing flow ────────────────────────────────────────

    fun performPairing() {
        val code = pairingCodeInput?.text?.toString()?.trim() ?: return
        if (code.length != 6) return
        pairingStatusText?.visibility = View.GONE

        // Cancel any previous pairing attempt to avoid duplicate flow collectors
        pairingJob?.cancel()
        pairingJob = activityScope.launch {
            try {
                pairingButton?.text = "Pairing..."
                pairingButton?.isEnabled = false

                mainViewModel.pair(code)

                // Watch for the ViewModel to flip to IDLE (meaning pairing succeeded)
                mainViewModel.currentScreen.collect { screen ->
                    if (screen == MainViewModel.Screen.IDLE) {
                        activity.switchToPaired()
                        return@collect
                    }
                }
            } catch (_: Exception) {
                // Errors are surfaced via mainViewModel.pairingError
            }
        }

        // Watch for pairing errors (reuses the same activityScope — cancelled on next attempt or onDestroy)
        activityScope.launch {
            mainViewModel.pairingError.collect { error ->
                if (error != null) {
                    pairingStatusText?.text = error
                    pairingStatusText?.visibility = View.VISIBLE
                    pairingButton?.text = "Pair Device"
                    pairingButton?.isEnabled = true
                    pairingCodeInput?.setText("")
                }
            }
        }
    }

    // ── ADB intent pairing ──────────────────────────────────

    fun handlePairCodeIntent(code: String) {
        Log.i(TAG, "Received pair_code via intent: ${code.take(2)}****")
        if (code.length == 6) {
            pairingCodeInput?.setText(code)
            performPairing()
        }
    }

    fun cancelPairing() {
        pairingJob?.cancel()
        pairingJob = null
    }
}
