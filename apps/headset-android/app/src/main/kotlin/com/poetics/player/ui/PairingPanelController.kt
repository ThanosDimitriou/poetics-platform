package com.poetics.player.ui

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.poetics.player.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Manages the VR pairing panel: View creation, input handling,
 * pairing flow orchestration, and ADB intent pairing support.
 *
 * Pairing itself is owned by [MainViewModel.pair]; this controller only renders
 * `isPairing` / `pairingError`. [UnifiedActivity] observes `currentScreen` and
 * swaps scenes once the device becomes paired.
 */
class PairingPanelController(
    private val mainViewModel: MainViewModel,
    private val activityScope: CoroutineScope,
) {

    companion object {
        private const val TAG = "PairingPanelController"
        private const val BUTTON_IDLE = "Pair Device"
        private const val BUTTON_BUSY = "Pairing..."
    }

    private var pairingCodeInput: EditText? = null
    private var pairingStatusText: TextView? = null
    private var pairingButton: TextView? = null
    private var observerJob: Job? = null
    private var suppressTextWatcher = false

    // ── Lifecycle ───────────────────────────────────────────

    /** Start observing the ViewModel. Idempotent; cancelled by [cancelPairing]. */
    fun start() {
        if (observerJob?.isActive == true) return
        observerJob = activityScope.launch {
            launch {
                mainViewModel.isPairing.collectLatest { busy ->
                    pairingButton?.text = if (busy) BUTTON_BUSY else BUTTON_IDLE
                    pairingButton?.isEnabled = !busy
                    pairingCodeInput?.isEnabled = !busy
                }
            }
            launch {
                mainViewModel.pairingError.collectLatest { error ->
                    if (error == null) {
                        pairingStatusText?.visibility = View.GONE
                    } else {
                        pairingStatusText?.text = error
                        pairingStatusText?.visibility = View.VISIBLE
                        setCode("")
                    }
                }
            }
        }
    }

    fun cancelPairing() {
        observerJob?.cancel()
        observerJob = null
    }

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
                text = "Enter the ${PairingCode.LENGTH}-character code shown on the operator dashboard"
                setTextColor(Color.argb(180, 200, 210, 230))
                textSize = 13f
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = VrGeometry.dp(context, 24) }
            })

            // Code input (EditText — triggers Quest system keyboard on tap)
            addView(EditText(context).apply {
                pairingCodeInput = this
                hint = "0".repeat(PairingCode.LENGTH)
                setHintTextColor(Color.argb(80, 200, 210, 230))
                setTextColor(Color.WHITE)
                textSize = 28f
                setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
                gravity = Gravity.CENTER
                letterSpacing = 0.3f
                inputType = InputType.TYPE_CLASS_TEXT or
                    InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or
                    InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                filters = arrayOf(InputFilter.AllCaps(), InputFilter.LengthFilter(PairingCode.LENGTH))
                isFocusable = true
                isFocusableInTouchMode = true
                setPadding(VrGeometry.dp(context, 16), VrGeometry.dp(context, 12), VrGeometry.dp(context, 16), VrGeometry.dp(context, 12))
                background = GradientDrawable().apply {
                    cornerRadius = VrGeometry.dp(context, 10).toFloat()
                    setColor(Color.argb(50, 130, 198, 255))
                    setStroke(VrGeometry.dp(context, 1), Color.argb(100, 130, 198, 255))
                }
                layoutParams = LinearLayout.LayoutParams(
                    VrGeometry.dp(context, 300),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    bottomMargin = VrGeometry.dp(context, 24)
                }

                // Explicitly show/hide the system keyboard on focus change
                setOnFocusChangeListener { v, hasFocus ->
                    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    if (hasFocus) {
                        Log.i(TAG, "EditText focused — requesting keyboard")
                        imm?.showSoftInput(v, InputMethodManager.SHOW_IMPLICIT)
                    } else {
                        imm?.hideSoftInputFromWindow(v.windowToken, 0)
                    }
                }
                // Also trigger on click as a fallback
                setOnClickListener { v ->
                    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    Log.i(TAG, "EditText clicked — requesting keyboard")
                    v.requestFocus()
                    imm?.showSoftInput(v, InputMethodManager.SHOW_IMPLICIT)
                }

                // Normalize to the dashboard's hex alphabet and auto-submit once complete
                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: Editable?) {
                        if (suppressTextWatcher) return
                        val raw = s?.toString().orEmpty()
                        val normalized = PairingCode.normalizeInput(raw)
                        if (normalized != raw) {
                            setCode(normalized)
                            return
                        }
                        if (PairingCode.isValid(normalized)) performPairing()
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
                text = if (mainViewModel.isPairing.value) BUTTON_BUSY else BUTTON_IDLE
                isEnabled = !mainViewModel.isPairing.value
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

            mainViewModel.pairingError.value?.let { error ->
                pairingStatusText?.text = error
                pairingStatusText?.visibility = View.VISIBLE
            }
        }
    }

    // ── Pairing flow ────────────────────────────────────────

    fun performPairing() {
        val code = PairingCode.normalizeInput(pairingCodeInput?.text?.toString().orEmpty())
        if (!PairingCode.isValid(code)) {
            pairingStatusText?.text = "Enter the ${PairingCode.LENGTH}-character dashboard code (0–9, A–F)"
            pairingStatusText?.visibility = View.VISIBLE
            return
        }
        if (mainViewModel.isPairing.value) return
        pairingStatusText?.visibility = View.GONE
        hideKeyboard()
        mainViewModel.pair(code)
    }

    // ── ADB intent pairing ──────────────────────────────────

    fun handlePairCodeIntent(rawCode: String) {
        val code = PairingCode.normalizeInput(rawCode)
        Log.i(TAG, "Received pair_code via intent: ${code.take(2)}****")
        if (!PairingCode.isValid(code)) {
            Log.w(TAG, "Ignoring malformed pair_code intent extra")
            return
        }
        if (pairingCodeInput != null) {
            setCode(code)
            performPairing()
        } else {
            // Panel view not inflated yet — the ViewModel owns the flow anyway.
            mainViewModel.pair(code)
        }
    }

    // ── Private helpers ─────────────────────────────────────

    private fun setCode(code: String) {
        val input = pairingCodeInput ?: return
        suppressTextWatcher = true
        try {
            input.setText(code)
            input.setSelection(code.length.coerceAtMost(input.text?.length ?: 0))
        } finally {
            suppressTextWatcher = false
        }
    }

    private fun hideKeyboard() {
        val input = pairingCodeInput ?: return
        val imm = input.context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.hideSoftInputFromWindow(input.windowToken, 0)
    }
}
