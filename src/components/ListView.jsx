import AtlasHome from './AtlasHome';
import ExplorerHome from './ExplorerHome';
import TrailHome from './TrailHome';

export default function ListView(props) {
  if (props.skin === 'trail') return <TrailHome {...props} />;
  return props.skin === 'explorer' ? <ExplorerHome {...props} /> : <AtlasHome {...props} />;
}
