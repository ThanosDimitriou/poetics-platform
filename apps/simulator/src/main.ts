/**
 * Poetics Headset Simulator — Entry Point
 */

import { HeadsetSimulator } from './simulator';
import { initUI } from './ui';

const sim = new HeadsetSimulator();
initUI(sim);
