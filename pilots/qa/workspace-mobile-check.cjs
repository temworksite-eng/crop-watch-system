// Use the same matching React and react-test-renderer pair as fieldlens-mobile-check.cjs.
// Exercises React branches and navigation. Native text measurement requires a device.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const React = require('react');
const Test = require('react-test-renderer');
const { act, createElement: h } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const mobile = createRequire(path.resolve(__dirname, '../../mobile/package.json'));
const keyboard = new Map();
let dimensions;
const listener = () => ({remove() {}});
const modules = {
  react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
  'react-native': {
    View:'view', Pressable:'pressable', ScrollView:'scroll', Modal:'modal', ActivityIndicator:'busy',
    KeyboardAvoidingView:'keyboard-view', Platform:{OS:'android'},
    StyleSheet:{create:style=>style}, useWindowDimensions:()=>dimensions,
    Keyboard:{isVisible:()=>false, addListener(key,fn) {
      if (!keyboard.has(key)) keyboard.set(key,new Set());
      const listeners = keyboard.get(key);
      listeners.add(fn);
      return {remove() {
        listeners.delete(fn);
        if (!listeners.size) keyboard.delete(key);
      }};
    }},
    AppState:{currentState:'active',addEventListener:listener}, BackHandler:{addEventListener:listener},
    Linking:{addEventListener:listener, getInitialURL:async()=>null},
  },
  './Typography':{Text:'text', TextInput:'input'}, './Icons':{Icon:'icon'},
  'expo-image':{Image:'image'}, 'react-native-safe-area-context':{SafeAreaView:'safe'},
  '../assets/field.webp':'field', '../assets/brand.png':'brand', '../assets/copy.json':mobile('./assets/copy.json'),
  './Display':{TabMotion:'motion',navigationSound(){},FieldHero:'hero'},
  './Home':{Home:'home'}, './Case':{IncidentList:'records'}, './Map':{MonitoringMap:'map'},
  './Conversations':{ConversationList:'inbox'}, './Bantay':{Bantay:'bantay',BantayButton:'launcher'},
  './Workspace':{ProfileView:'profile',Inbox:'alerts'}, './device':{readSecret:async()=>null,loadDrafts:async()=>[],lockWorkspace(){}},
  './push':{pushEnabled:async()=>false,flushRevocation:async()=>{}}, './facebook':{pendingFacebook:async()=>false},
  './api':{api:async()=>({unread:1}),publicRequest:async()=>({facebook:false})},
};
function screen(name, extra='') {
  const source = fs.readFileSync(mobile.resolve('./src/'+name+'.tsx'),'utf8');
  const result = mobile('@babel/core').transformSync(source+extra,{configFile:false,babelrc:false,filename:'screen.tsx',plugins:[
    [mobile('@babel/plugin-transform-typescript'),{isTSX:true}],
    [mobile('@babel/plugin-transform-react-jsx'),{runtime:'automatic'}],
    mobile('@babel/plugin-transform-modules-commonjs')]});
  const exports = {};
  new Function('require','exports',result.code)(id=>modules[id] || {},exports);
  return exports;
}
const {CopyLanguage,translate} = modules['./copy'] = screen('copy');
const {ActionGrid} = modules['./ui'] = screen('ui');
modules['./Display'].FieldPhoto = screen('Display').FieldPhoto;
const {Workspace,Auth} = screen('App','\nexport { Workspace, Auth };');
async function run() {
  let root;
  const render = async (element,lang) => act(async()=>{
    const tree = h(CopyLanguage.Provider,{value:lang},element);
    if (root) root.update(tree);
    else root=Test.create(tree);
  });
  const controls = role => root.root.findAllByType('pressable').filter(node=>node.props.accessibilityRole===role);
  const tabs = () => controls('tab');
  const key = event => act(async()=>keyboard.get(event).forEach(fn=>fn()));
  for (const [width,height,fontScale] of [[320,568,1],[360,780,1],[640,320,1],[320,568,1.7],[768,1024,1]]) {
    dimensions={width,height,fontScale,scale:2};
    for (const lang of ['en','fil','ceb']) {
      for (const role of ['farmer','technician','administrator']) {
        await render(h(Workspace,{key:role,profile:{id:role,role},online:true}),lang);
        assert.deepEqual(tabs().map(tab=>tab.props.accessibilityLabel),
          ['Home','Reports','Map','Messages'].map(label=>translate(label,lang)));
        assert.equal(controls('button').length,2);
        const dock = root.root.findByType('launcher').parent;
        assert.equal(dock.props.style.alignItems, 'flex-end');
        assert.equal(dock.children.at(-1).type,'launcher');
        assert.equal(dock.children[0].props.accessibilityRole,'tablist');
        assert.equal(dock.props.style.position,undefined);
        for (const button of controls('button')) assert.equal(button.props.style.width,48);
        for (const [i,target] of ['home','records','map','inbox'].entries()) {
          const tab=tabs()[i];
          assert.ok(tab.props.style.minHeight>=48 && tab.props.style.minWidth>=48);
          assert.equal(tab.props.style.flexBasis,fontScale>1?'48%':'auto');
          if (height<400) assert.equal(tab.props.style.flexDirection,'row');
          await act(async()=>tab.props.onPress());
          assert.ok(tabs()[i].props.accessibilityState.selected);
          assert.equal(root.root.findAllByType(target).length,1);
        }
        await act(async()=>tabs()[0].props.onPress());
        await act(async()=>root.root.findByType('launcher').props.onPress());
        assert.equal(root.root.findByType('bantay').props.open,true);
        await act(async()=>root.root.findByType('bantay').props.onClose());
        assert.equal(root.root.findByType('bantay').props.open,false);
        await key('keyboardDidShow');
        assert.equal(tabs().length,0);
        assert.equal(root.root.findAllByType('launcher').length,0);
        await key('keyboardDidHide');
        assert.equal(tabs().length,4);
        assert.equal(root.root.findAllByType('launcher').length,1);
        for (const [i,target] of ['profile','alerts'].entries()) {
          await act(async()=>controls('button').at(-1-i).props.onPress());
          assert.equal(root.root.findAllByType(target).length,1);
        }
      }
      await render(h(Auth,{available:true,language:lang}),lang);
      const photo = () => root.root.findByProps({source:'field'});
      const background = photo();
      assert.equal(background.props.pointerEvents,'none');
      assert.equal(background.props.contentFit,'cover');
      const guestDock=root.root.findByType('launcher').parent;
      assert.equal(guestDock.props.style.justifyContent,'flex-end');
      assert.equal(guestDock.children.at(-1).type,'launcher');
      assert.equal(root.root.findByType('keyboard-view').props.behavior,'padding');
      await key('keyboardDidShow');
      assert.deepEqual(root.root.findByType('safe').props.edges,['left','right','top']);
      assert.equal(root.root.findAllByType('launcher').length,0);
      assert.equal(photo(),background);
      await key('keyboardDidHide');
      assert.equal(root.root.findByType('safe').props.edges,undefined);
      await act(async()=>root.root.findByType('launcher').props.onPress());
      assert.equal(photo(),background);
      await act(async()=>root.root.findByType('bantay').props.onClose());
      await render(h(Auth,{available:false,language:lang}),lang);
      assert.equal(photo(),background);
      assert.equal(root.root.findAllByType('hero').length,0);
      await render(h(ActionGrid,null,h('action',null,translate('Go to case actions',lang)),h('action',null,translate('Open visit',lang))),lang);
      for (const space of [257,320,620]) {
        const grid=root.root.findAllByType('view')[0];
        await act(async()=>grid.props.onLayout({nativeEvent:{layout:{width:space}}}));
        const columns=space===257 || (space===320 && fontScale>1) ? 1 : 2;
        assert.equal(grid.children[0].props.style.flexBasis,columns===1?'100%':Math.floor((space-7)/2));
      }
    }
  }
  await act(async()=>root.unmount());
  assert.equal(keyboard.size,0);
  console.log('Passed 45 role, language and display combinations, persistent sign-in photo, keyboard events and action grids.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
