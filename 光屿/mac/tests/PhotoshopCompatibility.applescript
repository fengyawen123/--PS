-- Run with the directory of a temporary --test build after both recovery phases.
-- Only open newly generated copies. Do not save or close existing documents.
on run args
    set testPath to item 1 of args
    set checkCode to "
    (function (dir) {
        var sid=stringIDToTypeID;
        var report=['Photoshop '+app.version];
        function inspect(name, test) {
            var file=new File(dir+'/'+name);
            if (!file.exists) throw Error('Missing '+name);
            var previous=[];
            for(var i=0;i<app.documents.length;i++)previous.push(app.documents[i].id);
            try {var d=app.open(file)} catch (e) {throw Error('Could not open '+name+' / '+e.message)}
            for(var i=0;i<previous.length;i++)if(d.id===previous[i])throw Error('Already open');
            try {test(d)} finally {d.close(SaveOptions.DONOTSAVECHANGES)}
        }
        function descriptor(l) {
            var r=new ActionReference();
            r.putIdentifier(sid('layer'),l.id);
            return executeActionGet(r);
        }
        var original=app.displayDialogs;
        try {
            app.displayDialogs=DialogModes.NO;
            inspect('Compatibility.psd',function(d) {
                var smart=null,levels=false,styles=0,curves=false;
                for(var i=0;i<d.artLayers.length;i++) {
                    var l=d.artLayers[i];
                    if(l.kind===LayerKind.SMARTOBJECT)smart=l;
                    if(l.kind===LayerKind.CURVES)curves=true;
                    if(l.kind===LayerKind.LEVELS)levels=descriptor(l).getBoolean(sid('hasUserMask'));
                    if(l.kind===LayerKind.TEXT&&l.textItem.contents==='ABCD'){
                        var ranges=descriptor(l).getObjectValue(sid('textKey')).getList(sid('textStyleRange'));
                        styles=ranges.count;
                    }
                }
                report.push('masked levels='+levels+', type ranges='+styles+', smart object='+!!smart);
                if(!levels||styles<3||!smart||!curves)throw Error(report.join(' | '));
                var smartDesc=descriptor(smart);
                var smartProps=smartDesc.getObjectValue(sid('smartObjectMore'));
                var hasFilters=smartDesc.hasKey(sid('filterFX'))||smartProps.hasKey(sid('filterFX'));
                var hasWarp=smartProps.hasKey(sid('warp'));
                report.push('curves='+curves+', warp='+hasWarp+', smart filters='+hasFilters);
                if(!hasFilters||!hasWarp)throw Error(report.join(' | '));
                // Descend only into the synthetic three-level embedded PSD.
                function inspectChild(owner,layer,depth) {
                    var desc=descriptor(layer).getObjectValue(sid('smartObject'));
                    if(desc.hasKey(sid('linked'))&&desc.getBoolean(sid('linked')))throw Error('Expected embedded PSD');
                    var count=app.documents.length;
                    owner.activeLayer=layer;
                    try {executeAction(sid('placedLayerEditContents'),new ActionDescriptor(),DialogModes.NO)}
                    catch(e){throw Error('Could not open depth '+depth+' / '+e.message)}
                    if(app.documents.length!==count+1||app.activeDocument.id===owner.id)throw Error('No new document opened');
                    var child=app.activeDocument;
                    try {
                        if(depth<3){
                            if(child.artLayers[0].kind!==LayerKind.SMARTOBJECT)throw Error('Flattened nested object');
                            inspectChild(child,child.artLayers[0],depth+1);
                        }else{
                            if(child.layers.length!==2)throw Error('Missing internal layers');
                            child.activeLayer=child.layers[0];
                            child.activeLayer.name='Verified';
                            if(child.activeLayer.name!=='Verified')throw Error('Embedded layer not editable');
                            report.push('nested depth='+depth+', editable inner layers='+child.layers.length);
                        }
                    } finally {child.close(SaveOptions.DONOTSAVECHANGES)}
                }
                inspectChild(d,smart,1);
            });
            if(new File(dir+'/PSD-roundtrip.psd').exists)inspect('PSD-roundtrip.psd',function(d) {
                var boards=0,types=0;
                function visit(group){
                    for(var i=0;i<group.layers.length;i++) {
                        var layer=group.layers[i];
                        if(layer.typename==='LayerSet'){
                            var desc=descriptor(layer);
                            if(desc.hasKey(sid('artboardEnabled'))&&desc.getBoolean(sid('artboardEnabled')))boards++;
                            visit(layer);
                        }else if(layer.kind===LayerKind.TEXT)types++;
                    }
                }
                visit(d);
                report.push('artboards='+boards+', type layers='+types);
                if(boards<1||types<1)throw Error(report.join(' | '));
            });
            return report.join(' | ');
        } finally {app.displayDialogs=original}
    })(arguments[0])"
    with timeout of 90 seconds
        tell application id "com.adobe.Photoshop"
            return do javascript checkCode with arguments {testPath}
        end tell
    end timeout
end run
