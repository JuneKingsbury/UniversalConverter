import './styles/main.css';
import { createAppShell } from './ui/app-shell.js';

// Register all converters (cheap metadata registration, heavy deps lazy-loaded)
import './converters/image.js';
import './converters/audio.js';
import './converters/video.js';
import './converters/document.js';
import './converters/data.js';
import './converters/font.js';
import './converters/archive.js';

createAppShell();
