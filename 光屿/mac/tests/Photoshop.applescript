on run args
    set testPath to item 1 of args
    set checkCode to "
    (function (dir) {
      var first=new File(dir+'/划船人.psd'),out=new File(dir+'/Adobe-roundtrip.psd');
      if (!first.exists || out.exists) throw new Error('Fixture unavailable or destination exists');
      var d=app.open(first);
      try {
        var results=['Adobe Photoshop '+app.version, d.width.as('px'), d.height.as('px'), d.layers.length];
        for (var i=0;i<d.layers.length;i++){
          var layer=d.layers[i],ref=new ActionReference();
          ref.putIdentifier(stringIDToTypeID('layer'),layer.id);
          var desc=executeActionGet(ref);
          results.push(layer.name+': mask='+desc.getBoolean(stringIDToTypeID('hasUserMask')));
        }
        var opts=new PhotoshopSaveOptions();opts.layers=true;
        d.saveAs(out,opts,true,Extension.LOWERCASE);
        return results.join(' | ');
      } finally { d.close(SaveOptions.DONOTSAVECHANGES); }
    })(arguments[0])"
    with timeout of 75 seconds
        tell application id "com.adobe.Photoshop"
            return do javascript checkCode with arguments {testPath}
        end tell
    end timeout
end run
