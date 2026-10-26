package com.poetics.player.ui

import com.meta.spatial.core.Pose
import com.meta.spatial.core.Quaternion
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.QuadShapeOptions
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoProjection
import com.poetics.player.playback.VideoStereoMode
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class VrGeometryTest {

    private companion object {
        const val EPS = 1e-4f
        const val EPS_DEG = 0.05f

        /** The SDK's 4-arg constructor is (w, x, y, z); build a pure Y-axis rotation. */
        fun yawQuaternion(degrees: Float): Quaternion {
            val half = Math.toRadians(degrees.toDouble()) / 2.0
            return Quaternion(cos(half).toFloat(), 0f, sin(half).toFloat(), 0f)
        }

        fun assertVector(expected: Vector3, actual: Vector3, eps: Float = EPS) {
            assertEquals(expected.x, actual.x, eps, "x")
            assertEquals(expected.y, actual.y, eps, "y")
            assertEquals(expected.z, actual.z, eps, "z")
        }

        fun length(v: Vector3): Float = sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
    }

    // ── degreesToRadians / radiansToDegrees ─────────────────

    @Test
    fun `degreesToRadians converts the usual anchors`() {
        assertEquals(0.0, VrGeometry.degreesToRadians(0f), 1e-9)
        assertEquals(PI / 2, VrGeometry.degreesToRadians(90f), 1e-6)
        assertEquals(PI, VrGeometry.degreesToRadians(180f), 1e-6)
        assertEquals(-PI / 4, VrGeometry.degreesToRadians(-45f), 1e-6)
    }

    @Test
    fun `radiansToDegrees is the inverse of degreesToRadians`() {
        for (deg in listOf(-170f, -90f, 0f, 7.4f, 34f, 90f, 179.9f)) {
            assertEquals(deg, VrGeometry.radiansToDegrees(VrGeometry.degreesToRadians(deg)), 1e-4f)
        }
    }

    // ── angularSizeToMeters ─────────────────────────────────

    @Test
    fun `angularSizeToMeters spans 2 metres for 90 degrees at 1 metre`() {
        assertEquals(2.0f, VrGeometry.angularSizeToMeters(90f, 1f), EPS)
    }

    @Test
    fun `angularSizeToMeters scales linearly with distance`() {
        val atOne = VrGeometry.angularSizeToMeters(30f, 1f)
        assertEquals(atOne * 5.8f, VrGeometry.angularSizeToMeters(30f, 5.8f), 1e-3f)
    }

    @Test
    fun `angularSizeToMeters is zero for zero degrees and matches the tangent formula`() {
        assertEquals(0f, VrGeometry.angularSizeToMeters(0f, 10f), EPS)
        val expected = (2.0 * 3.0 * tan(Math.toRadians(20.0) / 2.0)).toFloat()
        assertEquals(expected, VrGeometry.angularSizeToMeters(20f, 3f), EPS)
    }

    // ── Subtitle panel dimensions ───────────────────────────

    @Test
    fun `subtitlePanelWidth derives from the configured angular width and distance`() {
        val expected = (2.0 * UnifiedActivity.SUBTITLE_DISTANCE_M *
            tan(Math.toRadians(UnifiedActivity.SUBTITLE_PANEL_WIDTH_DEGREES.toDouble()) / 2.0)).toFloat()
        assertEquals(expected, VrGeometry.subtitlePanelWidth(), EPS)
        assertEquals(3.5465f, VrGeometry.subtitlePanelWidth(), 1e-3f)
    }

    @Test
    fun `subtitlePanelHeight derives from the configured angular height and distance`() {
        val expected = (2.0 * UnifiedActivity.SUBTITLE_DISTANCE_M *
            tan(Math.toRadians(UnifiedActivity.SUBTITLE_PANEL_HEIGHT_DEGREES.toDouble()) / 2.0)).toFloat()
        assertEquals(expected, VrGeometry.subtitlePanelHeight(), EPS)
        assertTrue(VrGeometry.subtitlePanelHeight() < VrGeometry.subtitlePanelWidth())
    }

    @Test
    fun `subtitleDownOffset drops the strip by the configured angle below gaze`() {
        val expected = (UnifiedActivity.SUBTITLE_DISTANCE_M *
            tan(Math.toRadians(UnifiedActivity.SUBTITLE_VERTICAL_ANGLE_DEGREES.toDouble()))).toFloat()
        assertEquals(expected, VrGeometry.subtitleDownOffset(), EPS)
        assertEquals(0.7122f, VrGeometry.subtitleDownOffset(), 1e-3f)
    }

    @Test
    fun `viewerSubtitlePose sits ahead of and below an identity viewer`() {
        val viewer = Pose(Vector3(0f, 1.6f, 0f), Quaternion())
        val pose = VrGeometry.viewerSubtitlePose(viewer)
        assertVector(
            Vector3(0f, 1.6f - VrGeometry.subtitleDownOffset(), UnifiedActivity.SUBTITLE_DISTANCE_M),
            pose.t,
        )
        assertEquals(1f, pose.q.w, EPS)
    }

    // ── extractYaw ──────────────────────────────────────────

    @Test
    fun `extractYaw of the identity quaternion is zero`() {
        assertEquals(0f, VrGeometry.extractYaw(0f, 0f, 0f, 1f), EPS)
        assertEquals(0f, VrGeometry.extractYaw(Quaternion()), EPS)
    }

    @Test
    fun `extractYaw component overload is x y z w and agrees with the quaternion overload`() {
        val q = yawQuaternion(72f)
        assertEquals(VrGeometry.extractYaw(q), VrGeometry.extractYaw(q.x, q.y, q.z, q.w), EPS)
        assertEquals(72f, VrGeometry.radiansToDegrees(VrGeometry.extractYaw(0f, sin(Math.toRadians(36.0)).toFloat(), 0f, cos(Math.toRadians(36.0)).toFloat()).toDouble()), EPS_DEG)
    }

    @Test
    fun `extractYaw recovers pure Y-axis rotations across the full circle`() {
        for (deg in listOf(-179f, -135f, -90f, -45f, 0f, 30f, 90f, 135f, 179f)) {
            val q = yawQuaternion(deg)
            assertEquals(Math.toRadians(deg.toDouble()).toFloat(), VrGeometry.extractYaw(q), 1e-4f, "yaw $deg")
            assertEquals(deg, VrGeometry.extractYawDegrees(q), EPS_DEG, "yaw degrees $deg")
        }
    }

    @Test
    fun `extractYaw ignores pure pitch and pure roll`() {
        val half = Math.toRadians(40.0) / 2.0
        val pitch = Quaternion(cos(half).toFloat(), sin(half).toFloat(), 0f, 0f) // (w, x, y, z)
        val roll = Quaternion(cos(half).toFloat(), 0f, 0f, sin(half).toFloat())
        assertEquals(0f, VrGeometry.extractYaw(pitch), EPS)
        assertEquals(0f, VrGeometry.extractYaw(roll), EPS)
    }

    @Test
    fun `extractYaw agrees with the SDK Euler constructor for yaw`() {
        assertEquals(90f, VrGeometry.extractYawDegrees(Quaternion(0f, 90f, 0f)), EPS_DEG)
        assertEquals(-60f, VrGeometry.extractYawDegrees(Quaternion(0f, -60f, 0f)), EPS_DEG)
    }

    @Test
    fun `yawOnly strips pitch and roll but keeps heading`() {
        val tilted = Quaternion(25f, 70f, -15f)
        val flat = VrGeometry.yawOnly(tilted)
        assertEquals(VrGeometry.extractYawDegrees(tilted), VrGeometry.extractYawDegrees(flat), EPS_DEG)
        val forward = Pose(Vector3(0f), flat).forward()
        assertEquals(0f, forward.y, EPS, "yaw-only forward must be horizontal")
        assertEquals(1f, length(forward), EPS)
    }

    // ── Heading helpers ─────────────────────────────────────

    @Test
    fun `headingDegrees of +Z forward is zero`() {
        assertEquals(0f, VrGeometry.headingDegrees(Vector3(0f, 0f, 1f)), EPS_DEG)
    }

    @Test
    fun `forwardForHeading round-trips through headingDegrees`() {
        for (deg in listOf(-150f, -90f, -10f, 0f, 45f, 90f, 170f)) {
            val fwd = VrGeometry.forwardForHeading(deg)
            assertEquals(1f, length(fwd), EPS)
            assertEquals(0f, fwd.y, EPS)
            assertEquals(deg, VrGeometry.headingDegrees(fwd), EPS_DEG, "heading $deg")
        }
    }

    @Test
    fun `headingDegrees matches the SDK forward vector of a yawed pose`() {
        for (deg in listOf(-120f, -45f, 0f, 30f, 90f, 150f)) {
            val forward = Pose(Vector3(0f), yawQuaternion(deg)).forward()
            assertEquals(deg, VrGeometry.headingDegrees(forward), EPS_DEG, "heading $deg")
        }
    }

    @Test
    fun `headingsWithin handles wrap-around at 180 degrees`() {
        assertTrue(VrGeometry.headingsWithin(179f, -179f, 5f))
        assertTrue(VrGeometry.headingsWithin(-170f, 170f, 25f))
        assertTrue(VrGeometry.headingsWithin(10f, 10f, 0f))
        assertFalse(VrGeometry.headingsWithin(0f, 90f, 60f))
        assertFalse(VrGeometry.headingsWithin(-90f, 90f, 179f))
        assertTrue(VrGeometry.headingsWithin(-90f, 90f, 180f))
    }

    // ── Eye level ───────────────────────────────────────────

    @Test
    fun `isPlausibleEyeHeight rejects floor-level, negative, NaN and infinite values`() {
        assertTrue(VrGeometry.isPlausibleEyeHeight(1.6f))
        assertTrue(VrGeometry.isPlausibleEyeHeight(VrGeometry.MIN_PLAUSIBLE_EYE_HEIGHT_M))
        assertFalse(VrGeometry.isPlausibleEyeHeight(0f))
        assertFalse(VrGeometry.isPlausibleEyeHeight(0.2f))
        assertFalse(VrGeometry.isPlausibleEyeHeight(-1f))
        assertFalse(VrGeometry.isPlausibleEyeHeight(Float.NaN))
        assertFalse(VrGeometry.isPlausibleEyeHeight(Float.POSITIVE_INFINITY))
    }

    @Test
    fun `eyeLevelPosition keeps a tracked head position`() {
        val tracked = Pose(Vector3(0.3f, 1.72f, -0.4f), Quaternion())
        assertVector(Vector3(0.3f, 1.72f, -0.4f), VrGeometry.eyeLevelPosition(tracked))
    }

    @Test
    fun `eyeLevelPosition substitutes the default eye height when the pose is on the floor`() {
        val untracked = Pose(Vector3(0.5f, 0f, 0.5f), Quaternion())
        assertVector(Vector3(0.5f, VrGeometry.DEFAULT_EYE_HEIGHT_M, 0.5f), VrGeometry.eyeLevelPosition(untracked))
    }

    // ── horizontalForward ───────────────────────────────────

    @Test
    fun `horizontalForward flattens a pitched gaze onto the horizon`() {
        val lookingDown = Pose(Vector3(0f, 1.6f, 0f), Quaternion(35f, 0f, 0f))
        val fwd = VrGeometry.horizontalForward(lookingDown)
        assertEquals(0f, fwd.y, EPS)
        assertEquals(1f, length(fwd), EPS)
        assertEquals(0f, VrGeometry.headingDegrees(fwd), EPS_DEG)
    }

    @Test
    fun `horizontalForward falls back to the quaternion heading when looking straight down`() {
        val straightDown = Pose(Vector3(0f, 1.6f, 0f), Quaternion(90f, 40f, 0f))
        val fwd = VrGeometry.horizontalForward(straightDown)
        assertFalse(fwd.x.isNaN() || fwd.z.isNaN())
        assertEquals(1f, length(fwd), 1e-3f)
        assertEquals(0f, fwd.y, EPS)
    }

    // ── viewerFacingPose ────────────────────────────────────

    @Test
    fun `viewerFacingPose places the panel straight ahead at eye level for an identity viewer`() {
        val viewer = Pose(Vector3(0f, 1.6f, 0f), Quaternion())
        val pose = VrGeometry.viewerFacingPose(viewer, distance = 2f, rise = 0f)
        assertVector(Vector3(0f, 1.6f, 2f), pose.t)
        assertEquals(0f, VrGeometry.extractYawDegrees(pose.q), EPS_DEG)
    }

    @Test
    fun `viewerFacingPose applies rise relative to eye level`() {
        val viewer = Pose(Vector3(0f, 1.6f, 0f), Quaternion())
        assertEquals(1.6f + 0.96f, VrGeometry.viewerFacingPose(viewer, 5.7f, 0.96f).t.y, EPS)
        assertEquals(1.6f - 0.64f, VrGeometry.viewerFacingPose(viewer, 5.7f, -0.64f).t.y, EPS)
    }

    @Test
    fun `viewerFacingPose follows the viewer heading and faces back at them`() {
        for (deg in listOf(-135f, -90f, -30f, 45f, 90f, 160f)) {
            val eye = Vector3(1f, 1.5f, -2f)
            val viewer = Pose(eye, yawQuaternion(deg))
            val pose = VrGeometry.viewerFacingPose(viewer, distance = 3f, rise = 0.2f)

            val offset = pose.t - eye
            assertEquals(0.2f, offset.y, EPS, "rise")
            val horizontal = Vector3(offset.x, 0f, offset.z)
            assertEquals(3f, length(horizontal), 1e-3f, "distance")
            assertEquals(deg, VrGeometry.headingDegrees(horizontal), EPS_DEG, "placement heading $deg")
            assertEquals(deg, VrGeometry.extractYawDegrees(pose.q), EPS_DEG, "panel yaw $deg")

            // A panel's visible face is its local -Z; after yawing it must point back at the eye.
            val faceNormal = Pose(Vector3(0f), pose.q).forward() * -1f
            val toViewer = (eye - pose.t)
            val toViewerHorizontal = Vector3(toViewer.x, 0f, toViewer.z).normalize()
            assertVector(toViewerHorizontal, Vector3(faceNormal.x, 0f, faceNormal.z).normalize(), 1e-3f)
        }
    }

    @Test
    fun `viewerFacingPose ignores viewer pitch when placing the panel`() {
        val level = Pose(Vector3(0f, 1.6f, 0f), yawQuaternion(40f))
        val pitched = Pose(Vector3(0f, 1.6f, 0f), Quaternion(30f, 40f, 0f))
        val a = VrGeometry.viewerFacingPose(level, 2f, 0f)
        val b = VrGeometry.viewerFacingPose(pitched, 2f, 0f)
        assertVector(a.t, b.t, 1e-3f)
        assertEquals(VrGeometry.extractYawDegrees(a.q), VrGeometry.extractYawDegrees(b.q), 0.2f)
    }

    @Test
    fun `viewerFacingPose uses the default eye height for an untracked viewer`() {
        val untracked = Pose(Vector3(0f), Quaternion())
        val pose = VrGeometry.viewerFacingPose(untracked, 2f, 0f)
        assertEquals(VrGeometry.DEFAULT_EYE_HEIGHT_M, pose.t.y, EPS)
    }

    // ── spherePose / poseFor ────────────────────────────────

    @Test
    fun `spherePose centres the sphere on the viewer head with yaw only`() {
        val viewer = Pose(Vector3(0.2f, 1.7f, 0.1f), Quaternion(20f, 65f, -5f))
        val pose = VrGeometry.spherePose(viewer)
        assertVector(viewer.t, pose.t)
        assertEquals(VrGeometry.extractYawDegrees(viewer.q), VrGeometry.extractYawDegrees(pose.q), EPS_DEG)
        assertEquals(0f, pose.q.x, EPS)
        assertEquals(0f, pose.q.z, EPS)
    }

    @Test
    fun `spherePose lifts an untracked viewer to default eye height`() {
        val pose = VrGeometry.spherePose(Pose(Vector3(0f), Quaternion()))
        assertEquals(VrGeometry.DEFAULT_EYE_HEIGHT_M, pose.t.y, EPS)
    }

    @Test
    fun `poseFor routes spheres and flat media differently`() {
        val viewer = Pose(Vector3(0f, 1.6f, 0f), Quaternion())
        val sphere = VrGeometry.poseFor(VideoFormat.EQUIRECT_360_2D, viewer)
        assertVector(viewer.t, sphere.t)

        val flat = VrGeometry.poseFor(VideoFormat.FLAT_2D, viewer)
        assertVector(Vector3(0f, 1.6f + UnifiedActivity.FLAT_PANEL_RISE_M, UnifiedActivity.FLAT_PANEL_DISTANCE), flat.t)

        for (projection in listOf(VideoProjection.EQUIRECT_180, VideoProjection.EAC, VideoProjection.FISHEYE)) {
            val pose = VrGeometry.poseFor(VideoFormat(projection, VideoStereoMode.LEFT_RIGHT), viewer)
            assertVector(viewer.t, pose.t)
        }
    }

    // ── Format → SDK mapping ────────────────────────────────

    @Test
    fun `shapeFor maps projections to the matching panel shapes`() {
        assertTrue(VrGeometry.shapeFor(VideoFormat.FLAT_2D, 300f) is QuadShapeOptions)
        assertTrue(VrGeometry.shapeFor(VideoFormat.EQUIRECT_360_2D, 300f) is Equirect360ShapeOptions)
        assertTrue(VrGeometry.shapeFor(VideoFormat(VideoProjection.EAC, VideoStereoMode.MONO), 300f) is Equirect360ShapeOptions)
        assertTrue(VrGeometry.shapeFor(VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.MONO), 300f) is Equirect180ShapeOptions)
        assertTrue(VrGeometry.shapeFor(VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.TOP_BOTTOM), 300f) is Equirect180ShapeOptions)
    }

    @Test
    fun `stereoModeFor maps stereo layouts`() {
        assertEquals(StereoMode.None, VrGeometry.stereoModeFor(VideoFormat.FLAT_2D))
        assertEquals(StereoMode.LeftRight, VrGeometry.stereoModeFor(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT)))
        assertEquals(StereoMode.UpDown, VrGeometry.stereoModeFor(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM)))
    }

    @Test
    fun `displayFor picks surface sizes by projection and stereo layout`() {
        val flat = VrGeometry.displayFor(VideoFormat.FLAT_2D)
        assertEquals(1920, flat.width)
        assertEquals(1080, flat.height)

        val mono = VrGeometry.displayFor(VideoFormat.EQUIRECT_360_2D)
        assertEquals(UnifiedActivity.MONO_SPHERE_SURFACE_WIDTH, mono.width)
        assertEquals(UnifiedActivity.MONO_SPHERE_SURFACE_HEIGHT, mono.height)

        val stereo = VrGeometry.displayFor(VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT))
        assertEquals(UnifiedActivity.STEREO_SPHERE_SURFACE_WIDTH, stereo.width)
        assertEquals(UnifiedActivity.STEREO_SPHERE_SURFACE_HEIGHT, stereo.height)
    }

    @Test
    fun `isStereo and videoZIndexFor follow the format`() {
        assertFalse(VrGeometry.isStereo(VideoFormat.FLAT_2D))
        assertTrue(VrGeometry.isStereo(VideoFormat(VideoProjection.FLAT, VideoStereoMode.TOP_BOTTOM)))
        assertEquals(0, VrGeometry.videoZIndexFor(VideoFormat.FLAT_2D))
        assertEquals(-1, VrGeometry.videoZIndexFor(VideoFormat.EQUIRECT_360_2D))
        assertEquals(-1, VrGeometry.videoZIndexFor(VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.MONO)))
    }

    @Test
    fun `panel constants are self-consistent`() {
        assertTrue(abs(UnifiedActivity.FLAT_PANEL_WIDTH / UnifiedActivity.FLAT_PANEL_HEIGHT - 16f / 9f) < 1e-3f)
        assertTrue(UnifiedActivity.SPHERE_RADIUS_M > UnifiedActivity.SUBTITLE_DISTANCE_M)
        assertTrue(UnifiedActivity.STATUS_PANEL_HEIGHT_WITH_HEADLINE_M > UnifiedActivity.STATUS_PANEL_HEIGHT_M)
    }
}
