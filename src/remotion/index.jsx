/* eslint-disable react-refresh/only-export-components */
import {Composition, registerRoot} from 'remotion';
import {ArticleShort, FPS} from './ArticleShort.jsx';
import {getVideoDuration} from './timeline.js';

const defaults = {article: {title: 'Một câu chuyện đáng chia sẻ', source: 'article2video.local'}, scenes: [{id: 'cover', type: 'cover', layout: 'cover', headline: 'Một câu chuyện đáng chia sẻ', text: 'Biến bài viết thành video dọc tự động.', image: null, caption: '', duration: 5}], audioSettings: {voiceEnabled: false, voiceVolume: 1, musicUrl: null, musicVolume: .14}};
const Root = () => <Composition id="ArticleShort" component={ArticleShort} width={1080} height={1920} fps={FPS} durationInFrames={150} defaultProps={defaults} calculateMetadata={({props}) => ({durationInFrames: getVideoDuration(props.scenes)})}/>;
registerRoot(Root);
