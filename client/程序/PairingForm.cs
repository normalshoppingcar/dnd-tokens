using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Web.Script.Serialization;

namespace OBRLibrary {
  // Local protocol. All paths and IDs are revalidated by the worker on every edit.
  public class Photo {
    public string target,oid,path,name,preview,reserved,used,group;
    public string work,section,actor,variant,title,aliases;
    public bool synced,pinned,custom;
    public override string ToString() {return name;}
  }
  public class Character {
    public string key,rel,oid,name,eng,cr,src,current,kind;
    public string @lock;
    public bool duplicate,other;
    public override string ToString() {return name;}
  }
  public class Orphan {
    public string key,target,action,label,file;
    public override string ToString() {return label;}
  }
  public class Catalog {
    public string message,focus;
    public int id;
    public bool ok,manualOnly,paused;
    public Photo[] pictures;
    public string[] works;
    public Character[] cards;
    public Orphan[] missing;
  }
  sealed partial class PairingForm : Form {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr value,string text);
    readonly Color ink=Color.FromArgb(27,52,60), soft=Color.FromArgb(78,102,112), accent=Color.FromArgb(16,101,90);
    readonly Color pale=Color.FromArgb(220,242,236), line=Color.FromArgb(210,224,223);
    readonly Font regular=new Font("Microsoft YaHei UI",9.5f);
    readonly Font bold=new Font("Microsoft YaHei UI",10f,FontStyle.Bold);
    readonly Font small=new Font("Microsoft YaHei UI",8.5f);
    readonly ToolTip help=new ToolTip{AutoPopDelay=12000};
    readonly string directory;
    readonly Action<string> submit;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=16777216};
    readonly Dictionary<string,Bitmap> thumbs=new Dictionary<string,Bitmap>();
    readonly Dictionary<string,Photo> displayed=new Dictionary<string,Photo>(StringComparer.OrdinalIgnoreCase);
    readonly ListBox photos=new ListBox(),cards=new ListBox();
    readonly TextBox findPhoto=new TextBox(),findCard=new TextBox();
    readonly ComboBox filter=new ComboBox();
    sealed class FolderState {public string search="",selected="",scope;public int filter=0,top=0;}
    readonly FolderState tokenState=new FolderState(),portraitState=new FolderState();
    bool viewingPortraits=false;
    string Group {get{return viewingPortraits?"Portraits":"Tokens";}}
    string GroupLabel {get{return viewingPortraits?"立绘图":"Token 图";}}
    FolderState CurrentFolder {get{return viewingPortraits?portraitState:tokenState;}}
    Button tokenTab,portraitTab,openFolder;
    Bitmap selectedGlyph,plainGlyph;
    readonly PictureBox preview=new PictureBox();
    readonly CheckBox manual=new CheckBox();
    readonly Timer timeout=new Timer { Interval=55000 };
    Label top,summary,picked,dest,info,location,imageCount,cardCount;
    Button refresh,browse,assign,unlock,reserve,orphans;
    Catalog model;
    Bitmap large;
    string focusPath=""; int seq=0;
    bool busy,rendering,refreshLater;
    Photo Picture {get{return photos.SelectedItem as Photo;}}
    Character Card {get{return cards.SelectedItem as Character;}}
    static bool Has(string val){return !String.IsNullOrEmpty(val);}
    static bool Same(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    static bool ContainsText(string s,string term){return (s??"").IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0;}
    static string ShortPath(string s) {return (s??"").Replace("敌人数据/自创敌人/角色json/","").Replace("自创NPC/","").Replace("敌人数据/自创敌人/","");}
    Label Caption(string text,bool strong=false) {
      return new Label{Text=text,Font=strong?bold:regular,ForeColor=strong?ink:soft,TextAlign=ContentAlignment.MiddleLeft,
        Dock=DockStyle.Fill,AutoEllipsis=true,UseMnemonic=false,Margin=new Padding(4,1,4,1)};
    }
    Button Btn(string text,Action action,bool primary=false) {
      var b=new Button{AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,Text=text,Font=regular,
        FlatStyle=FlatStyle.Flat,BackColor=primary?accent:Color.White,ForeColor=primary?Color.White:ink,
        Padding=new Padding(9,5,9,5),Cursor=Cursors.Hand,Margin=new Padding(4,1,4,1)};
      b.FlatAppearance.BorderColor=primary?accent:line;
      b.Click+=delegate{if(!busy)action();};return b;
    }
    Bitmap FolderGlyph(Color tab,Color front) {
      var b=new Bitmap(24,20);
      using(var g=Graphics.FromImage(b))
      using(var back=new SolidBrush(tab))
      using(var face=new SolidBrush(front)){
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.FillPolygon(back,new[]{new Point(2,2),new Point(10,2),new Point(13,5),new Point(21,5),new Point(21,17),new Point(2,17)});
        g.FillPolygon(face,new[]{new Point(4,7),new Point(23,7),new Point(21,17),new Point(2,17)});
      }
      return b;
    }
    Button FolderTab(bool portrait) {
      var b=Btn(portrait?"立绘图":"Token 图",delegate {SwitchFolder(portrait);});
      b.AutoSize=false;b.Dock=DockStyle.Fill;b.Padding=new Padding(3,1,3,1);b.Margin=new Padding(4,1,4,4);
      b.TextImageRelation=TextImageRelation.ImageBeforeText;b.ImageAlign=ContentAlignment.MiddleRight;b.TextAlign=ContentAlignment.MiddleLeft;
      b.AccessibleName=portrait?"立绘图文件夹":"Token 图文件夹";return b;
    }
    void PaintFolder(Button tab,bool chosen,string label,string group){
      int count=model==null?0:model.pictures.Count(p=>p.group==group);
      tab.Text="  "+label+"   "+count;
      tab.Image=chosen?selectedGlyph:plainGlyph;tab.Font=chosen?bold:regular;
      tab.BackColor=chosen?accent:Color.White;tab.ForeColor=chosen?Color.White:ink;
      tab.FlatAppearance.BorderColor=chosen?accent:line;
      tab.FlatAppearance.MouseOverBackColor=chosen?Color.FromArgb(12,90,81):pale;
    }
    void UpdateFolders(){
      PaintFolder(tokenTab,!viewingPortraits,"Token 图","Tokens");
      PaintFolder(portraitTab,viewingPortraits,"立绘图","Portraits");
      photos.AccessibleName=GroupLabel+"列表";
    }
    void KeepFolder(){
      var active=CurrentFolder;active.search=findPhoto.Text;active.filter=filter.SelectedIndex;
      active.selected=Picture==null?"":Picture.target;active.top=photos.Items.Count==0?0:photos.TopIndex;
    }
    void SwitchFolder(bool portrait){
      if(rendering||model==null||portrait==viewingPortraits)return;
      string carry=CurrentFolder.scope;KeepFolder();viewingPortraits=portrait;
      var state=CurrentFolder;
      rendering=true;
      try {findPhoto.Text=state.search;filter.SelectedIndex=state.filter;UpdateFolders();focusPath="";FillDirectory(carry);}
      finally {rendering=false;}
      Rebuild(true,state.selected);
      if(photos.Items.Count>0)photos.TopIndex=Math.Max(0,Math.Min(state.top,photos.Items.Count-1));
      SetMessage(photos.Items.Count==0?"当前分类没有符合条件的图片。请调整筛选，或点「选择图片文件…」添加。":
        "正在浏览"+GroupLabel+"。从其他位置导入的新图会放到「手动配图\\"+Group+"」。");
    }
    void OpenPhotoDirectory(){
      var p=Picture;if(p==null)return;
      string dir=Path.GetDirectoryName(p.path);
      try{
        if(!Directory.Exists(dir))throw new DirectoryNotFoundException();
        Process.Start(new ProcessStartInfo(dir){UseShellExecute=true});
      }catch{SetMessage("找不到这张图的文件夹，请刷新列表。",true);}
    }
    TableLayoutPanel Rows(params int[] heights) {
      var t=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=heights.Length,Margin=Padding.Empty};
      t.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      foreach(int h in heights)t.RowStyles.Add(h==0?new RowStyle(SizeType.Percent,100):
        h<0?new RowStyle(SizeType.AutoSize):new RowStyle(SizeType.Absolute,h));
      return t;
    }
    TableLayoutPanel Split(float percent) {
      var t=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=Padding.Empty};
      t.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,percent));
      t.ColumnStyles.Add(percent==100?new ColumnStyle(SizeType.AutoSize):new ColumnStyle(SizeType.Percent,100-percent));
      t.RowStyles.Add(new RowStyle(SizeType.Percent,100));return t;
    }
    FlowLayoutPanel Strip() {
      return new FlowLayoutPanel{Dock=DockStyle.Fill,AutoSize=true,Margin=Padding.Empty,WrapContents=false,Padding=Padding.Empty};
    }
    void ConfigureList(ListBox box,TextBox search,string name) {
      search.Dock=DockStyle.Fill;search.AccessibleName=name;search.Font=regular;search.Margin=new Padding(4,5,4,6);
      search.HandleCreated+=delegate{SendMessage(search.Handle,0x1501,(IntPtr)1,name);};
      search.TextChanged+=delegate{if(!rendering)Rebuild(box==photos);};
      box.Dock=DockStyle.Fill;box.DrawMode=DrawMode.OwnerDrawFixed;box.ItemHeight=60;
      box.BorderStyle=BorderStyle.None;box.BackColor=Color.White;box.IntegralHeight=false;
      box.DrawItem+=DrawRow;box.SelectedIndexChanged+=delegate{if(!rendering)SelectionChanged();};
    }
    public PairingForm(string folder,Icon icon,Action<string> send) {
      directory=folder;submit=send;Text="手动配图  ·  OBR 自创资料库"; Icon=icon;
      AutoScaleMode=AutoScaleMode.Dpi;Font=regular;BackColor=Color.FromArgb(242,247,246);ForeColor=ink;
      StartPosition=FormStartPosition.CenterScreen;MinimumSize=new Size(1040,603);ClientSize=new Size(1240,704);
      var body=Rows(64,0,51,46);
      body.Padding=new Padding(15,6,15,15);Controls.Add(body);
      var head=Split(100);
      top=Caption("手动配图",true);top.Font=new Font("Microsoft YaHei UI",17f,FontStyle.Bold);top.ForeColor=accent;
      var brand=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=Padding.Empty};
      brand.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,145));
      brand.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,324));
      brand.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      brand.Controls.Add(top,0,0);head.Controls.Add(brand,0,0);
      var shortcuts=Strip();shortcuts.Padding=new Padding(0,12,0,0);
      orphans=Btn("处理失效记录",ManageMissing);orphans.Visible=false;
      refresh=Btn("刷新列表",RefreshCatalog);
      browse=Btn("选择图片文件…",ChooseFile);
      shortcuts.Controls.Add(orphans);shortcuts.Controls.Add(refresh);shortcuts.Controls.Add(browse);
      head.Controls.Add(shortcuts,1,0);body.Controls.Add(head,0,0);
      var main=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=4,RowCount=1,Margin=Padding.Empty};
      main.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,18.5f));
      main.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,28));
      main.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,28));
      main.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,25.5f));
      main.RowStyles.Add(new RowStyle(SizeType.Percent,100));body.Controls.Add(main,0,1);
      main.Controls.Add(CreateDirectoryPane(),0,0);
      var images=Rows(38,37,0);images.BackColor=Color.White;images.Padding=new Padding(7);images.Margin=new Padding(3,0,6,0);
      filter.DropDownStyle=ComboBoxStyle.DropDownList;filter.Width=108;filter.Margin=new Padding(4,5,4,2);filter.Font=regular;
      filter.Items.AddRange(new object[]{"全部状态","未配图","已预留","已使用","已手动指定"});filter.SelectedIndex=0;
      filter.SelectedIndexChanged+=delegate{if(!rendering)Rebuild(true);};filter.AccessibleName="图片筛选";
      var title=Split(100);imageCount=Caption("2   选图片",true);title.Controls.Add(imageCount,0,0);title.Controls.Add(filter,1,0);
      var folders=Split(50);
      folders.Padding=new Padding(0,10,0,5);brand.Controls.Add(folders,1,0);
      selectedGlyph=FolderGlyph(Color.FromArgb(237,173,65),Color.FromArgb(255,222,143));
      plainGlyph=FolderGlyph(Color.FromArgb(47,119,114),Color.FromArgb(96,167,155));
      tokenTab=FolderTab(false);portraitTab=FolderTab(true);
      folders.Controls.Add(tokenTab,0,0);folders.Controls.Add(portraitTab,1,0);UpdateFolders();
      images.Controls.Add(title,0,0);images.Controls.Add(findPhoto,0,1);images.Controls.Add(photos,0,2);
      ConfigureList(photos,findPhoto,"搜索角色、形态或文件名");
      main.Controls.Add(images,1,0);
      var targets=Rows(38,37,0,44);targets.BackColor=Color.White;targets.Padding=new Padding(7);targets.Margin=new Padding(4,0,5,0);
      cardCount=Caption("3   目标角色卡",true);targets.Controls.Add(cardCount,0,0);
      targets.Controls.Add(findCard,0,1);targets.Controls.Add(cards,0,2);
      ConfigureList(cards,findCard,"搜索中文名、英文名或 JSON 文件名");cards.AccessibleName="目标角色";
      var hint=Caption("还没写卡？选好图后，可点下方「预留给新卡」。");hint.Font=small;
      targets.Controls.Add(hint,0,3);main.Controls.Add(targets,2,0);
      var view=Rows(38,0,34,44,55,60);view.BackColor=Color.White;view.Padding=new Padding(12,7,12,8);view.Margin=new Padding(5,0,3,0);
      var viewTitle=Split(100);
      openFolder=Btn("打开所在文件夹",OpenPhotoDirectory);
      openFolder.Padding=new Padding(5,1,5,1);openFolder.Font=small;openFolder.Anchor=AnchorStyles.Right;
      viewTitle.Controls.Add(Caption("配图预览",true),0,0);viewTitle.Controls.Add(openFolder,1,0);
      view.Controls.Add(viewTitle,0,0);
      preview.Dock=DockStyle.Fill;preview.SizeMode=PictureBoxSizeMode.Zoom;preview.Margin=new Padding(3);
      preview.BackColor=Color.FromArgb(226,234,234);
      view.Controls.Add(preview,0,1);
      picked=Caption("选择一张图片",true);view.Controls.Add(picked,0,2);
      location=Caption("");location.Font=small;view.Controls.Add(location,0,3);
      dest=Caption("尚未选定角色",true);dest.ForeColor=accent;view.Controls.Add(dest,0,4);
      info=Caption("");info.Font=small;view.Controls.Add(info,0,5);main.Controls.Add(view,3,0);
      summary=Caption("正在读取本地图片和角色卡…");body.Controls.Add(summary,0,2);
      var foot=Split(100);
      manual.Text="新图仅手动匹配";manual.AutoSize=true;manual.Anchor=AnchorStyles.Left;
      help.SetToolTip(manual,"开启后仍会上传图片，暂停按名称自动分配。预留和已指定的头像继续更新。");
      manual.CheckedChanged+=delegate{if(!rendering&&!busy)Request("mode",new Dictionary<string,object>{{"value",manual.Checked}});};
      foot.Controls.Add(manual,0,0);
      var actions=Strip();
      reserve=Btn("预留给新卡",Reserve);unlock=Btn("解除指定",Unlock);assign=Btn("指定并同步",Assign,true);
      actions.Controls.Add(reserve);actions.Controls.Add(unlock);actions.Controls.Add(assign);
      foot.Controls.Add(actions,1,0);body.Controls.Add(foot,0,3);
      timeout.Tick+=delegate{timeout.Stop();busy=false;SetMessage("暂未收到回复。请稍后刷新列表，查看刚才的操作是否已保存。",true);EnableActions();};
      Shown+=delegate{RefreshCatalog();};
      FormClosed+=delegate{timeout.Dispose();help.Dispose();ClearImages();selectedGlyph.Dispose();plainGlyph.Dispose();};
      EnableActions();
    }
    static Bitmap OpenPhoto(Photo p,int max) {
      if(p==null)return null;
      Bitmap decoded=null;
      Image input=null;
      MemoryStream stream=null;
      try {
        if(Has(p.preview)) {
          byte[] raw=File.ReadAllBytes(p.preview);int w=BitConverter.ToInt32(raw,0),h=BitConverter.ToInt32(raw,4);
          if(w<1||h<1||w>512||h>512||raw.Length!=8+4*w*h)return null;
          decoded=new Bitmap(w,h,PixelFormat.Format32bppArgb);
          var buf=decoded.LockBits(new Rectangle(0,0,w,h),ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);
          try{Marshal.Copy(raw,8,buf.Scan0,w*h*4);}finally{decoded.UnlockBits(buf);}
          input=decoded;
        } else {
          if(new FileInfo(p.path).Length>25*1024*1024)return null;
          stream=new MemoryStream(File.ReadAllBytes(p.path));
          input=Image.FromStream(stream,false,true);
        }
        if((long)input.Width*input.Height>80000000)return null;
        float factor=Math.Min(1f,(float)max/Math.Max(input.Width,input.Height));
        var bmp=new Bitmap(Math.Max(1,(int)(input.Width*factor)),Math.Max(1,(int)(input.Height*factor)));
        using(var g=Graphics.FromImage(bmp)) {
          g.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
          g.DrawImage(input,0,0,bmp.Width,bmp.Height);
        }
        return bmp;
      }catch{return null;}
      finally{if(input!=null)input.Dispose();else if(decoded!=null)decoded.Dispose();if(stream!=null)stream.Dispose();}
    }
    void ClearImages(){
      preview.Image=null;
      if(large!=null){large.Dispose();large=null;}
      foreach(var b in thumbs.Values)if(b!=null)b.Dispose();thumbs.Clear();
    }
    Photo PhotoFor(string target){
      Photo p;if(!Has(target))return null;
      return displayed.TryGetValue(target,out p)?p:null;
    }
    static string StateOf(Photo p) {
      if(Has(p.reserved))return "已预留  ·  "+p.reserved;
      if(Has(p.used))return (p.pinned?"手动指定  ·  ":"使用中  ·  ")+p.used;
      return p.synced?"未配图":"未配图  ·  待上传";
    }
    void DrawRow(object sender,DrawItemEventArgs e) {
      var list=sender as ListBox;
      if(list==null||e.Index<0||e.Index>=list.Items.Count)return;
      Photo pic=list.Items[e.Index] as Photo;
      Character c=list.Items[e.Index] as Character;
      string primary="",secondary="",state="";
      if(c!=null){
        pic=PhotoFor(c.current);
        primary=c.name;
        secondary=c.kind+"  ·  "+Path.GetFileName(c.rel);
        state=c.duplicate?"标识冲突":Has(c.@lock)?"已指定":("CR "+c.cr);
      } else if(pic!=null) {
        primary=Has(pic.title)?pic.title:pic.name;secondary=StateOf(pic);
        if(!Has(pic.reserved)&&!Has(pic.used)) {
          secondary+="  ·  "+pic.work;
          if(Has(pic.section))secondary+="  ·  "+pic.section;
          else if(!Same(primary,pic.name))secondary+="  ·  "+pic.name;
        }
      }else return;
      var g=e.Graphics;var r=e.Bounds;
      bool on=(e.State&DrawItemState.Selected)!=0;
      using(var brush=new SolidBrush(on?pale:Color.White))g.FillRectangle(brush,r);
      if(on) using(var active=new SolidBrush(accent))g.FillRectangle(active,r.Left,r.Top,3,r.Height);
      int edge=Math.Max(24,r.Height-14),left=r.Left+9;
      var tile=new Rectangle(left,r.Top+7,edge,edge);
      using(var fill=new SolidBrush(Color.FromArgb(233,238,240)))g.FillRectangle(fill,tile);
      Bitmap thumb=null;
      if(pic!=null&&!thumbs.TryGetValue(pic.oid,out thumb)){
        thumb=OpenPhoto(pic,90);thumbs[pic.oid]=thumb;
      }
      if(thumb!=null){
        float k=(float)edge/Math.Max(thumb.Width,thumb.Height);
        int w=Math.Max(1,(int)(k*thumb.Width)),h=Math.Max(1,(int)(k*thumb.Height));
        g.DrawImage(thumb,tile.Left+(edge-w)/2,tile.Top+(edge-h)/2,w,h);
      } else {
        TextRenderer.DrawText(g,c!=null?"角":"图",regular,tile,soft,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
      }
      var opts=TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix|TextFormatFlags.VerticalCenter;
      int x=tile.Right+7,y=r.Top+3,width=Math.Max(24,r.Right-x-4);
      int badge=Has(state)?TextRenderer.MeasureText(state,small).Width+5:0;
      TextRenderer.DrawText(g,primary,regular,new Rectangle(x,y,Math.Max(18,width-badge),r.Height/2),on?accent:ink,opts);
      if(Has(state))TextRenderer.DrawText(g,state,small,new Rectangle(r.Right-badge-4,y,badge,r.Height/2),accent,opts|TextFormatFlags.Right);
      TextRenderer.DrawText(g,secondary,small,new Rectangle(x,r.Top+r.Height/2-2,width,r.Height/2-3),soft,opts);
      using(var p=new Pen(Color.FromArgb(236,240,240)))g.DrawLine(p,r.Left+8,r.Bottom-1,r.Right-4,r.Bottom-1);
    }
    void Rebuild(bool left,string preferred=null) {
      if(model==null||rendering)return;
      string image=Picture==null?"":Picture.target,person=Card==null?"":Card.key;
      if(preferred!=null)image=preferred;
      if(Has(focusPath))image=focusPath;
      ListBox box=left?photos:cards;rendering=true;box.BeginUpdate();
      try{
        box.Items.Clear();int index=-1;
        if(left) {
          string q=findPhoto.Text.Trim();
          var branch=ActiveBranch;
          IEnumerable<Photo> subset=model.pictures.Where(p=>Same(p.group,Group)&&branch.Matches(p));
          if(Has(branch.work))subset=subset.OrderBy(p=>PhaseOrder(p.section)).ThenBy(p=>p.section).ThenBy(p=>p.actor).ThenBy(p=>Has(p.variant));
          foreach(var p in subset) {
            if(!ContainsText(Searchable(p),q))continue;
            int f=filter.SelectedIndex;
            if(f==1&&(Has(p.used)||Has(p.reserved)) || f==2&&!Has(p.reserved) || f==3&&!Has(p.used) || f==4&&!p.pinned)continue;
            if(Same(p.target,image))index=box.Items.Count;
            box.Items.Add(p);
          }
          imageCount.Text="2   选图片   "+box.Items.Count+" 张";
          if(index<0 && box.Items.Count>0)index=0;
          if(Has(focusPath)&&index>=0&&Same(((Photo)box.Items[index]).target,focusPath))focusPath="";
        }else{
          string q=findCard.Text.Trim();
          foreach(var c in model.cards) {
            if(!ContainsText(c.name+" "+c.eng+" "+c.rel+" "+c.src+" "+c.kind,q))continue;
            if(c.key==person)index=box.Items.Count;
            box.Items.Add(c);
          }
          cardCount.Text="3   目标角色卡   "+box.Items.Count+" 张";
        }
        box.SelectedIndex=index;
      }finally{box.EndUpdate();rendering=false;}
      SelectionChanged();
    }
    void SelectionChanged(){
      var p=Picture;var c=Card;
      preview.Image=null;
      if(large!=null)large.Dispose();
      large=OpenPhoto(p,580);preview.Image=large;
      picked.Text=p==null?"没有符合条件的图片":p.name;
      location.Text=p==null?(Has(ActiveBranch.work)?"点「全部作品」可保留关键词跨作品搜索。":"请修改关键词或切换到「全部状态」。"):(large==null?"无法预览  ·  ":"")+StateOf(p)+"\r\n"+Category(p);
      dest.Text=c==null?"请选择目标角色":c.name+"\r\n"+ShortPath(c.rel);
      info.Text=c==null?"卡片尚未写好时，先选图再点「预留给新卡」。":
        (c.duplicate?"来源和英文名重复，请先修正。":"当前头像    "+(Has(c.current)?Path.GetFileName(c.current):c.other?"外部链接":"暂无")+
          "\r\n"+(Has(c.@lock)?("手动指定    "+Path.GetFileName(c.@lock)):("来源    "+c.src+"    CR "+c.cr)));
      help.SetToolTip(picked,p==null?"":p.target);
      help.SetToolTip(location,p==null?"":p.path);
      help.SetToolTip(dest,c==null?"":c.rel);
      help.SetToolTip(info,c==null?"":(Has(c.@lock)?c.@lock:c.current));
      EnableActions();
    }
    void EnableActions(){
      if(IsDisposed)return;
      var p=Picture;var c=Card;
      assign.Enabled=!busy&&p!=null&&c!=null&&!c.duplicate&&!Same(c.@lock,p.target);
      assign.Text=c!=null&&p!=null&&Same(c.@lock,p.target)?"已指定":(model!=null&&model.paused?"保存指定":"指定并同步");
      unlock.Enabled=!busy&&c!=null&&Has(c.@lock);
      reserve.Enabled=!busy&&p!=null&&(!p.pinned||Has(p.reserved));
      reserve.Text=p!=null&&Has(p.reserved)?"取消预留":"预留给新卡";
      manual.Enabled=!busy&&model!=null;
      openFolder.Enabled=!busy&&p!=null;
      organize.Enabled=!busy&&p!=null;
      orphans.Enabled=refresh.Enabled=browse.Enabled=!busy;
    }
    void SetMessage(string msg,bool problem=false){
      summary.Text=msg;summary.ForeColor=problem?Color.FromArgb(158,64,28):accent;
      help.SetToolTip(summary,msg);
    }
    void Request(string action,Dictionary<string,object> payload=null) {
      if(busy || IsDisposed)return;
      if(payload==null)payload=new Dictionary<string,object>();
      payload["action"]=action;payload["id"]=++seq;
      busy=true;EnableActions();timeout.Start();
      if(action!="catalog")SetMessage("正在核对本地文件…");
      submit("pair\t"+Convert.ToBase64String(Encoding.UTF8.GetBytes(json.Serialize(payload))));
    }
    internal void RefreshCatalog(){
      if(IsDisposed)return;
      if(busy){refreshLater=true;return;}
      Request("catalog");
    }
    internal void Status(string type,string text) {
      if(IsDisposed)return;
      if(type=="ok"||type=="warning"||type=="pause"||type=="error") {
        SetMessage(text,type=="error"||type=="warning");
        if(type!="error")RefreshCatalog();
      } else if(type=="work")SetMessage(text);
    }
    internal void Receive(string line) {
      if(IsDisposed)return;
      try {
        var data=json.Deserialize<Catalog>(Encoding.UTF8.GetString(Convert.FromBase64String(line)));
        if(data.id!=seq)return;
        busy=false;timeout.Stop();
        if(!data.ok){
          SetMessage(data.message,true);
          if(model!=null){rendering=true;manual.Checked=model.manualOnly;rendering=false;}
          EnableActions();return;
        }
        bool first=model==null;model=data;
        rendering=true;
        ClearImages();
        displayed.Clear();foreach(var pic in model.pictures)displayed[pic.target]=pic;
        manual.Checked=model.manualOnly;
        orphans.Visible=model.missing.Length>0;
        if(model.missing.Length>0)orphans.Text="失效配对 ("+model.missing.Length+")";
        if(Has(data.focus))focusPath=data.focus;
        if(Has(focusPath)){
          Photo chosen=PhotoFor(focusPath);
          if(chosen!=null){
            bool portrait=chosen.group=="Portraits";
            if(portrait!=viewingPortraits){KeepFolder();viewingPortraits=portrait;}
            filter.SelectedIndex=0;
            if(!ContainsText(Searchable(chosen),findPhoto.Text.Trim()))findPhoto.Clear();
          }
        }
        UpdateFolders();
        FillDirectory();
        rendering=false;
        Rebuild(true);Rebuild(false);
        if(Has(data.message))SetMessage(data.message+(data.paused?"  现在已暂停，恢复后会同步。":""));
        else if(first||Has(focusPath)) {
          if(Has(focusPath)) {SetMessage("所选文件尚未进入图片列表。请检查格式或「不上传」目录。",true);focusPath="";}
          else SetMessage(data.paused?"同步已暂停。可先指定配图，恢复同步后将自动发布。":data.manualOnly?
            "新图上传后等待手动分配。预留和已指定的图仍会更新。":"在左侧选择作品或角色。手动指定后，同名新图不会替换所选头像。");
        }
        EnableActions();
        if(refreshLater){refreshLater=false;RefreshCatalog();}
      } catch(Exception) {
        timeout.Stop();busy=false;rendering=false;EnableActions();SetMessage("读取图片列表失败。请刷新列表或重新打开窗口。",true);
      }
    }
    void ChooseFile() {
      var here=Picture!=null?Path.GetDirectoryName(Picture.path):Path.Combine(directory,"手动配图",Group);
      using(var picker=new OpenFileDialog {Title="选择"+GroupLabel,Filter="图片文件|*.png;*.jpg;*.jpeg;*.webp;*.gif",
        InitialDirectory=Directory.Exists(here)?here:directory,RestoreDirectory=true,Multiselect=false,CheckFileExists=true,DereferenceLinks=false}) {
        if(picker.ShowDialog(this)!=DialogResult.OK)return;
        string path=Path.GetFullPath(picker.FileName);
        string prefix=Path.GetFullPath(directory).TrimEnd('\\')+"\\";
        if(path.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)) {
          focusPath="tokens/"+path.Substring(prefix.Length).Replace('\\','/');
          RefreshCatalog();return;
        }
        EditLabel(path);
      }
    }
    void Assign(){
      var p=Picture;var c=Card;if(p==null||c==null||c.duplicate)return;
      Request("assign",new Dictionary<string,object>{{"target",p.target},{"pictureOid",p.oid},{"key",c.key},{"rel",c.rel},{"cardOid",c.oid}});
    }
    void Unlock(){
      var c=Card;if(c==null||!Has(c.@lock))return;
      Request("unlock",new Dictionary<string,object>{{"key",c.key},{"target",c.@lock}});
    }
    void Reserve(){
      var p=Picture;if(p==null)return;
      if(Has(p.reserved)){
        Request("cancel",new Dictionary<string,object>{{"target",p.target},{"file",p.reserved}});
        return;
      }
      using(var d=new Form{Text="预留给新卡",Icon=Icon,Font=regular,StartPosition=FormStartPosition.CenterParent,
        FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ClientSize=new Size(516,252)}) {
        var layout=Rows(32,45,38,51,0);layout.Padding=new Padding(15);d.Controls.Add(layout);
        layout.Controls.Add(Caption("选中的图    "+p.name,true),0,0);
        layout.Controls.Add(Caption("填入将来要用的 JSON 文件名，可省略 .json。"),0,1);
        var text=new TextBox{Dock=DockStyle.Fill,MaxLength=150,Margin=new Padding(4),AccessibleName="未来的 JSON 文件名"};
        layout.Controls.Add(text,0,2);
        layout.Controls.Add(Caption("保存同名的单角色文件后会自动配图。遇到重名文件或多角色合包时，程序会保留预留，等你选定角色。"),0,3);
        var row=Strip();row.FlowDirection=FlowDirection.RightToLeft;
        var yes=Btn("保存预留",delegate{if(text.Text.Trim().Length>0)d.DialogResult=DialogResult.OK;},true);
        var no=Btn("取消",delegate{d.DialogResult=DialogResult.Cancel;});
        row.Controls.Add(yes);row.Controls.Add(no);layout.Controls.Add(row,0,4);
        d.CancelButton=no;d.AcceptButton=yes;d.Shown+=delegate{text.Focus();};
        if(d.ShowDialog(this)!=DialogResult.OK)return;
        Request("reserve",new Dictionary<string,object>{{"target",p.target},{"pictureOid",p.oid},{"file",text.Text}});
      }
    }
    void ManageMissing() {
      if(model==null||model.missing.Length==0)return;
      using(var d=new Form{Text="失效的配图记录",Icon=Icon,Font=regular,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(630,295)}) {
        var body=Rows(52,0,44);body.Padding=new Padding(12);d.Controls.Add(body);
        body.Controls.Add(Caption("文件或角色已不在同步目录。可移回原文件，或在这里解除记录。解除记录会保留线上图片和角色当前的头像。"),0,0);
        var list=new ListBox{Dock=DockStyle.Fill,IntegralHeight=false,HorizontalScrollbar=true};
        list.Items.AddRange(model.missing);list.SelectedIndex=0;body.Controls.Add(list,0,1);
        var row=Strip();row.FlowDirection=FlowDirection.RightToLeft;
        row.Controls.Add(Btn("解除所选记录",delegate{d.DialogResult=DialogResult.OK;}));
        row.Controls.Add(Btn("关闭",delegate{d.DialogResult=DialogResult.Cancel;}));body.Controls.Add(row,0,2);
        if(d.ShowDialog(this)!=DialogResult.OK||list.SelectedIndex<0)return;
        var item=(Orphan)list.SelectedItem;
        Request(item.action,new Dictionary<string,object>{{"target",item.target},{"key",item.key},{"file",item.file}});
      }
    }
  }
}
