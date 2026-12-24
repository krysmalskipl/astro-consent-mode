import type { ResolvedConsentOptions } from './types';

/**
 * Builds the inline ES5-friendly JavaScript executed immediately in <head>.
 * Sets Google Consent Mode v2 defaults, reads existing cookies synchronously,
 * and sets up window.__acm for dynamic consent application and tag loading.
 */
export function buildHeadScript(options: ResolvedConsentOptions): string {
  const {
    gtmId = '',
    ga4Id = '',
    metaPixelId = '',
    clarityId = '',
    mode,
    revision,
    waitForUpdate,
    adsDataRedaction,
    urlPassthrough,
  } = options;

  const hasGoogle = Boolean(gtmId || ga4Id);
  const hasMeta = Boolean(metaPixelId);
  const hasClarity = Boolean(clarityId);
  const configured = ['necessary'];
  if (options.hasAnalytics) configured.push('analytics');
  if (options.hasMarketing) configured.push('marketing');

  // Note: Plain ES5 syntax without external imports for head-inline execution
  return `(function(){
var mode=${JSON.stringify(mode)};
var gtmId=${JSON.stringify(gtmId)};
var ga4Id=${JSON.stringify(ga4Id)};
var metaPixelId=${JSON.stringify(metaPixelId)};
var clarityId=${JSON.stringify(clarityId)};
var rev=${revision};
var cfgCats=${JSON.stringify(configured)};
var gLoaded=false;
var metaLoaded=false;
var clLoaded=false;
var lastSignals=null;
var lastDataLayer=null;

function getHead(){return document.head||document.getElementsByTagName('head')[0]||document.documentElement;}

function loadGoogle(){
  if(gLoaded)return;
  gLoaded=true;
  var s=document.createElement('script');
  s.async=true;
  if(gtmId){
    window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});
    s.src='https://www.googletagmanager.com/gtm.js?id='+gtmId;
  }else if(ga4Id){
    s.src='https://www.googletagmanager.com/gtag/js?id='+ga4Id;
    window.gtag('js',new Date());
    window.gtag('config',ga4Id);
  }
  getHead().appendChild(s);
}

function loadMeta(){
  if(metaLoaded||!metaPixelId)return;
  metaLoaded=true;
  (function(f,b,e,v,n,t,s){
    if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=true;n.version='2.0';n.queue=[];
    t=b.createElement(e);t.async=true;t.src=v;
    s=getHead();s.appendChild(t);
  })(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  window.fbq('init',metaPixelId);
  window.fbq('track','PageView');
}

function loadClarity(){
  if(clLoaded||!clarityId)return;
  clLoaded=true;
  (function(c,l,a,r,i,t,y){
    c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
    t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
    y=getHead();y.appendChild(t);
  })(window,document,"clarity","script",clarityId);
}

${
  hasGoogle
    ? `window.dataLayer=window.dataLayer||[];
window.gtag=function(){window.dataLayer.push(arguments);};
window.gtag('consent','default',{
  ad_storage:'denied',
  ad_user_data:'denied',
  ad_personalization:'denied',
  analytics_storage:'denied',
  personalization_storage:'denied',
  functionality_storage:'granted',
  security_storage:'granted',
  wait_for_update:${waitForUpdate}
});
${adsDataRedaction ? `window.gtag('set','ads_data_redaction',true);` : ''}
${urlPassthrough ? `window.gtag('set','url_passthrough',true);` : ''}`
    : ''
}

function emit(name,detail){
  var ev;
  try{ev=new CustomEvent(name,{detail:detail});}
  catch(e){ev=document.createEvent('CustomEvent');ev.initCustomEvent(name,false,false,detail);}
  window.dispatchEvent(ev);
}

window.__acm={
  categories:[],
  hasConsent:function(cat){return window.__acm.categories.indexOf(cat)!==-1;},
  apply:function(cats,source){
    cats=cats||[];
    source=source||'sync';
    var filtered=[];
    for(var i=0;i<cats.length;i++){
      if(cfgCats.indexOf(cats[i])!==-1&&filtered.indexOf(cats[i])===-1){
        filtered.push(cats[i]);
      }
    }
    window.__acm.categories=filtered.slice();
    var an=filtered.indexOf('analytics')!==-1;
    var mk=filtered.indexOf('marketing')!==-1;
    var sigKey=(an?'1':'0')+(mk?'1':'0');

    ${
      hasGoogle
        ? `if(window.gtag&&(source==='decision'||sigKey!==lastSignals||window.dataLayer!==lastDataLayer)){
      lastSignals=sigKey;
      lastDataLayer=window.dataLayer;
      window.gtag('consent','update',{
        analytics_storage:an?'granted':'denied',
        ad_storage:mk?'granted':'denied',
        ad_user_data:mk?'granted':'denied',
        ad_personalization:mk?'granted':'denied',
        personalization_storage:mk?'granted':'denied'
      });
    }
    if(mode==='advanced'||an||(gtmId&&mk)){
      loadGoogle();
    }
    if(gtmId&&source==='decision'){
      window.dataLayer.push({event:'acm_consent_update',acm_analytics:an,acm_marketing:mk});
    }`
        : ''
    }

    ${
      hasMeta
        ? `if(mk){
      if(!metaLoaded){loadMeta();}
      else if(window.fbq){window.fbq('consent','grant');}
    }else if(metaLoaded&&window.fbq){
      window.fbq('consent','revoke');
    }`
        : ''
    }

    ${
      hasClarity
        ? `var adState=mk?'granted':'denied';
    var anState=an?'granted':'denied';
    if(mode==='advanced'){
      if(!clLoaded)loadClarity();
      if(window.clarity){window.clarity('consentv2',{ad_Storage:adState,analytics_Storage:anState});}
    }else{
      if(an){
        if(!clLoaded)loadClarity();
        if(window.clarity){window.clarity('consentv2',{ad_Storage:adState,analytics_Storage:'granted'});}
      }else if(clLoaded&&window.clarity){
        window.clarity('consentv2',{ad_Storage:'denied',analytics_Storage:'denied'});
      }
    }`
        : ''
    }

    emit('acm:consent',{categories:filtered.slice(),analytics:an,marketing:mk,source:source});
  }
};

var savedCats=null;
try{
  var m=document.cookie.match(/(?:^|; *)cc_cookie=([^;]+)/);
  if(m){
    var parsed=JSON.parse(decodeURIComponent(m[1]));
    var sRev=typeof parsed.revision==='number'?parsed.revision:0;
    if(sRev===rev&&Array.isArray(parsed.categories)){
      var known=null;
      if(parsed.data&&typeof parsed.data.acmCategories==='string'){
        known=parsed.data.acmCategories.split(',');
      }else if(Object.prototype.toString.call(parsed.services)==='[object Object]'){
        known=[];
        for(var key in parsed.services){
          if(Object.prototype.hasOwnProperty.call(parsed.services,key))known.push(key);
        }
      }
      savedCats=[];
      for(var i=0;i<parsed.categories.length;i++){
        var cat=parsed.categories[i];
        if(cfgCats.indexOf(cat)!==-1&&(known===null||known.indexOf(cat)!==-1)){
          savedCats.push(cat);
        }
      }
    }
  }
}catch(e){}

if(savedCats){
  window.__acm.apply(savedCats,'restore');
}else if(mode==='advanced'){
  ${hasGoogle ? `loadGoogle();` : ''}
  ${
    hasClarity
      ? `loadClarity();
  if(window.clarity){window.clarity('consentv2',{ad_Storage:'denied',analytics_Storage:'denied'});}`
      : ''
  }
}
})();`;
}
