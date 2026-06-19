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
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.tan

/**
 * VR geometry utilities: video format → Spatial SDK mapping,
 * subtitle pose tracking, and viewer-relative positioning helpers.
 */
object VrGeometry {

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
        } else if (format.stereoMode == VideoStereoMode.TOP_BOTTOM || format.stereoMode == VideoStereoMode.LEFT_RIGHT) {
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

    fun poseFor(format: VideoFormat): Pose {
        return if (format.projection == VideoProjection.FLAT) {
            Pose(Vector3(0f, UnifiedActivity.FLAT_PANEL_HEIGHT_FROM_FLOOR, UnifiedActivity.FLAT_PANEL_DISTANCE))
        } else {
            Pose(Vector3(0f, 0f, 0f))
        }
    }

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

    private fun subtitleDownOffset(): Float =
        (UnifiedActivity.SUBTITLE_DISTANCE_M * tan(degreesToRadians(UnifiedActivity.SUBTITLE_VERTICAL_ANGLE_DEGREES))).toFloat()

    private fun angularSizeToMeters(degrees: Float, distance: Float): Float =
        (2.0 * distance * tan(degreesToRadians(degrees) / 2.0)).toFloat()

    private fun degreesToRadians(degrees: Float): Double = degrees * PI / 180.0

    /**
     * Compute a [Pose] facing the viewer at [distance] meters in front
     * and [rise] meters above their current horizontal gaze direction.
     *
     * Per Meta Spatial SDK panel tutorial:
     *   - Quaternion(0f, 180f, 0f) faces a panel back toward the user
     *   - Pose.forward() returns the entity's forward direction
     *
     * Uses only SDK-native methods — no manual trig for position.
     */
    fun viewerFacingPose(viewerPose: Pose, distance: Float, rise: Float): Pose {
        // Use the SDK's own forward() to get the viewer's gaze direction
        val rawFwd = viewerPose.forward().normalize()
        // Project to horizontal plane (ignore head pitch)
        val horizontalFwd = Vector3(rawFwd.x, 0f, rawFwd.z).normalize()

        // Place the panel [distance] meters ahead of the viewer
        val pos = viewerPose.t + horizontalFwd * distance + Vector3(0f, rise, 0f)

        // Compute the panel's yaw from the horizontal forward vector.
        // atan2(x, z) gives the angle from +Z axis in the XZ plane.
        val viewerYawDeg = Math.toDegrees(
            atan2(horizontalFwd.x.toDouble(), horizontalFwd.z.toDouble())
        ).toFloat()
        // Add 180° so the panel's front face points back at the viewer
        val panelQ = Quaternion(0f, viewerYawDeg + 180f, 0f)
        return Pose(pos, panelQ)
    }

    /** Extract yaw (Y-axis rotation) from a quaternion. */
    fun extractYaw(q: Quaternion): Float {
        return atan2(
            2.0 * (q.w * q.y + q.x * q.z),
            1.0 - 2.0 * (q.y * q.y + q.z * q.z),
        ).toFloat()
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
