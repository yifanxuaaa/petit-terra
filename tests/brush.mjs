import assert from 'node:assert/strict';
import {stroke, mask} from '../web/js/brush.js';

const map = {W: 20, inside:(x,y)=> x>=0 && y>=0 && x<20 && y<20};
for (const size of [1,2,3]) {
  const cells = stroke([[10,10]],size,'paint',map);
  assert.equal(cells.size,size*size);
  assert.deepEqual(mask(cells,map.W).rows,Array(size).fill('#'.repeat(size)));
  assert.equal(stroke([[4,8],[10,8]],size,'line',map).size,(6+size)*size);
}
assert.deepEqual(mask(stroke([[7,8]],2,'paint',map),map.W),{at:[6,7],rows:['##','##']});
assert.equal(stroke([[0,0]],2,'paint',map).size,1);
assert.equal(stroke([[4,4],[6,8]],3,'box',map).size,15);
assert.equal(stroke([[8,8]],5,'paint',map).size,21);
