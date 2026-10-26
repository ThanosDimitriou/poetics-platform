package com.poetics.player.ui

import android.content.Context
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.Quaternion
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.Controller
import com.meta.spatial.toolkit.ControllerType
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelShapeOptions
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.QuadShapeOptions
import com.meta.spatial.toolkit.Visible
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoProjection
import com.poetics.player.playback.VideoStereoMode
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * VR geometry utilities: video format → Spatial SDK mapping,
 * subtitle pose tracking, and viewer-relative positioning helpers.
 *
 * Coordinate facts (verified against the SDK's [Pose.forward] implementation and on
 * device): the identity pose faces **+Z**, +Y is up, and a panel's visible face points
 * towards its local **-Z**. Every pose produced here is derived from the live viewer pose,
 * so callers never need to hard-code an axis sign.
 */
object VrGeometry {

    /** Eye height assumed when the tracked viewer pose is missing or implausible. */
    const val DEFAULT_EYE_HEIGHT_M = 1.6f

    /** Viewer heights below this are treated as "headset not worn / pose not tracked yet". */
    const val MIN_PLAUSIBLE_EYE_HEIGHT_M = 0.5f

    private const val EPSILON = 1e-4f

    // ── Video format → Spatial SDK mapping ───────────────────

    fun shapeFor(format: VideoFormat, sphereRadius: Float): MediaPanelShapeOptions {
        return when (format.projection) {
            VideoProjection.FLAT -> QuadShapeOptions(
                width = UnifiedActivity.FLAT_PANEL_WIDTH,
                height = UnifiedActivity.FLAT_PANEL_HEIGHT,
            )
            VideoProjection.EQUIRECT_180 -> Equirect180ShapeOptions(radius = sphereRadius)
            VideoProjection.EQUIRECT_360 -> Equirect360ShapeOptions(radius = sphereRadius)
            VideoProjection.EAC -> Equirect360ShapeOptions(radius = sphereRadius)
            VideoProjection.FISHEYE -> Equirect180ShapeOptions(radius = sphereRadius)
        }
    }

    fun stereoModeFor(format: VideoFormat): StereoMode {
        return when (format.stereoMode) {
            VideoStereoMode.MONO -> StereoMode.None
            VideoStereoMode.LEFT_RIGHT -> StereoMode.LeftRight
            VideoStereoMode.TOP_BOTTOM -> StereoMode.UpDown
        }
    }

    fun displayFor(format: VideoFormat): PixelDisplayOptions {
        return if (format.projection == VideoProjection.FLAT) {
            PixelDisplayOptions(width = 1920, height = 1080)
        } else if (isStereo(format)) {
            PixelDisplayOptions(
                width = UnifiedActivity.STEREO_SPHERE_SURFACE_WIDTH,
                height = UnifiedActivity.STEREO_SPHERE_SURFACE_HEIGHT,
            )
        } else {
            PixelDisplayOptions(
                width = UnifiedActivity.MONO_SPHERE_SURFACE_WIDTH,
                height = UnifiedActivity.MONO_SPHERE_SURFACE_HEIGHT,
            )
        }
    }

    fun isStereo(format: VideoFormat): Boolean = format.stereoMode != VideoStereoMode.MONO

    /** zIndex so flat media composites normally while spheres render as the sky backdrop. */
    fun videoZIndexFor(format: VideoFormat): Int = if (format.projection == VideoProjection.FLAT) 0 else -1

    /**
     * Pose for the video panel entity, computed from where the viewer currently is.
     *
     * - Spheres (180/360/EAC/fisheye) are centred on the viewer's head so the horizon of
     *   the equirect frame sits exactly at eye level, and yaw-aligned to the viewer's
     *   heading so the front of the content is where they are looking at launch.
     *   Pitch/roll are deliberately discarded: tilting a sky sphere makes users sick.
     * - Flat media is placed [UnifiedActivity.FLAT_PANEL_DISTANCE] in front of the viewer,
     *   at eye level, facing them.
     */
    fun poseFor(format: VideoFormat, viewerPose: Pose): Pose {
        return if (format.projection == VideoProjection.FLAT) {
            viewerFacingPose(viewerPose, UnifiedActivity.FLAT_PANEL_DISTANCE, UnifiedActivity.FLAT_PANEL_RISE_M)
        } else {
            spherePose(viewerPose)
        }
    }

    /** Eye-level, yaw-only pose for a sky sphere surrounding the viewer. */
    fun spherePose(viewerPose: Pose): Pose {
        return Pose(eyeLevelPosition(viewerPose), yawOnly(viewerPose.q))
    }

    /**
     * Viewer head position, falling back to [DEFAULT_EYE_HEIGHT_M] above the origin when
     * the pose is implausible (headset off, tracking not started yet).
     */
    fun eyeLevelPosition(viewerPose: Pose): Vector3 {
        val t = viewerPose.t
        return if (isPlausibleEyeHeight(t.y)) t else Vector3(t.x, DEFAULT_EYE_HEIGHT_M, t.z)
    }

    fun isPlausibleEyeHeight(y: Float): Boolean = y.isFinite() && y >= MIN_PLAUSIBLE_EYE_HEIGHT_M

    // ── Subtitle positioning ────────────────────────────────

    fun viewerSubtitlePose(viewerPose: Pose): Pose {
        val subtitlePosition = viewerPose.t +
            viewerPose.forward().normalize() * UnifiedActivity.SUBTITLE_DISTANCE_M -
            viewerPose.up().normalize() * subtitleDownOffset()
        return Pose(subtitlePosition, viewerPose.q)
    }

    fun subtitlePanelWidth(): Float =
        angularSizeToMeters(UnifiedActivity.SUBTITLE_PANEL_WIDTH_DEGREES, UnifiedActivity.SUBTITLE_DISTANCE_M)

    fun subtitlePanelHeight(): Float =
        angularSizeToMeters(UnifiedActivity.SUBTITLE_PANEL_HEIGHT_DEGREES, UnifiedActivity.SUBTITLE_DISTANCE_M)

    /** Vertical drop (metres) that places the subtitle strip [UnifiedActivity.SUBTITLE_VERTICAL_ANGLE_DEGREES] below gaze. */
    fun subtitleDownOffset(): Float =
        (UnifiedActivity.SUBTITLE_DISTANCE_M * tan(degreesToRadians(UnifiedActivity.SUBTITLE_VERTICAL_ANGLE_DEGREES))).toFloat()

    // ── Pure math helpers ───────────────────────────────────

    /** Width in metres of an object spanning [degrees] of the field of view at [distance] metres. */
    fun angularSizeToMeters(degrees: Float, distance: Float): Float =
        (2.0 * distance * tan(degreesToRadians(degrees) / 2.0)).toFloat()

    fun degreesToRadians(degrees: Float): Double = degrees * PI / 180.0

    fun radiansToDegrees(radians: Double): Float = (radians * 180.0 / PI).toFloat()

    /** Yaw (rotation about +Y) of a quaternion, in radians within (-π, π]. */
    fun extractYaw(q: Quaternion): Float = extractYaw(q.x, q.y, q.z, q.w)

    /** Yaw (rotation about +Y) of the quaternion (x, y, z, w), in radians within (-π, π]. */
    fun extractYaw(x: Float, y: Float, z: Float, w: Float): Float {
        return atan2(
            2.0 * (w * y + x * z),
            1.0 - 2.0 * (y * y + z * z),
        ).toFloat()
    }

    fun extractYawDegrees(q: Quaternion): Float = radiansToDegrees(extractYaw(q).toDouble())

    /** Quaternion with the same heading as [q] but no pitch or roll. */
    fun yawOnly(q: Quaternion): Quaternion = Quaternion(0f, extractYawDegrees(q), 0f)

    /** Heading (degrees) a panel must be yawed to so its -Z face points back along [forward]. */
    fun headingDegrees(forward: Vector3): Float =
        radiansToDegrees(atan2(forward.x.toDouble(), forward.z.toDouble()))

    /** Forward vector for a heading, inverse of [headingDegrees]. */
    fun forwardForHeading(headingDegrees: Float): Vector3 {
        val radians = degreesToRadians(headingDegrees)
        return Vector3(sin(radians).toFloat(), 0f, cos(radians).toFloat())
    }

    /**
     * Horizontal (y = 0) unit vector of the viewer's gaze. When the viewer looks almost
     * straight up or down the horizontal component vanishes, so we fall back to the
     * heading encoded in the orientation quaternion rather than returning NaN.
     */
    fun horizontalForward(viewerPose: Pose): Vector3 {
        val raw = viewerPose.forward()
        val horizontalLength = sqrt(raw.x * raw.x + raw.z * raw.z)
        if (horizontalLength > EPSILON) {
            return Vector3(raw.x / horizontalLength, 0f, raw.z / horizontalLength)
        }
        return forwardForHeading(extractYawDegrees(viewerPose.q))
    }

    /**
     * Compute a [Pose] facing the viewer at [distance] metres in front and [rise] metres
     * above their eye level (negative to drop below).
     *
     * The panel is yawed to the viewer's heading; because a panel's visible face is its
     * local -Z, rotating it by the heading makes that face point straight back at the
     * viewer regardless of which way they are standing.
     */
    fun viewerFacingPose(viewerPose: Pose, distance: Float, rise: Float): Pose {
        val horizontalFwd = horizontalForward(viewerPose)
        val eye = eyeLevelPosition(viewerPose)
        val pos = eye + horizontalFwd * distance + Vector3(0f, rise, 0f)
        return Pose(pos, Quaternion(0f, headingDegrees(horizontalFwd), 0f))
    }

    /** True when two headings differ by less than [toleranceDegrees], handling wrap-around. */
    fun headingsWithin(aDegrees: Float, bDegrees: Float, toleranceDegrees: Float): Boolean {
        var delta = abs(aDegrees - bDegrees) % 360f
        if (delta > 180f) delta = 360f - delta
        return delta <= toleranceDegrees
    }

    // ── Controller suppression ──────────────────────────────

    fun suppressTrackedInputModels(entity: Entity?) {
        val dataModel = entity?.dataModel ?: return
        val controllerEntityIds = dataModel.queryAll(intArrayOf(Controller.id), intArrayOf()) ?: return
        controllerEntityIds.forEach { entityId ->
            Entity(dataModel, entityId).setComponents(
                Controller(
                    buttonState = 0,
                    changedButtons = 0,
                    isActive = false,
                    type = ControllerType.CONTROLLER,
                    directTouchEnabled = false,
                    directTouchButtonState = 0,
                    laserEnabled = false,
                ),
                Visible(false),
            )
        }
    }

    // ── dp utility ──────────────────────────────────────────

    fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density).toInt()
    }
}
