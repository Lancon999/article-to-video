import {Container, getContainer} from '@cloudflare/containers';

export class ArticleVideoContainer extends Container {
  defaultPort = 8080;
  requiredPorts = [8080];
  sleepAfter = '2h';
  enableInternet = true;
  pingEndpoint = '/api/health';
  envVars = {
    NODE_ENV: 'production',
    PORT: '8080',
    HOST: '0.0.0.0',
    CHROMIUM_PATH: '/usr/bin/chromium',
    EDGE_TTS_PYTHON: '/usr/bin/python3',
    FFMPEG_PATH: 'ffmpeg',
    FFPROBE_PATH: 'ffprobe',
    PROJECT_STORAGE_DRIVER: 'filesystem',
  };
}

export default {
  fetch(request, env) {
    // One named instance keeps generation, render jobs and immediate downloads
    // on the same ephemeral filesystem for the first production deployment.
    return getContainer(env.ARTICLE_VIDEO_CONTAINER, 'article2video-singleton').fetch(request);
  },
};
