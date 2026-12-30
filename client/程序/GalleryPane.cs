using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Windows.Forms;
using System.Collections.Generic;

namespace OBRLibrary {
  sealed partial class PairingForm {
    sealed class Branch {
      public string work="",section="",actor="";
      public int count;
      public bool Matches(Photo p) {
        return (!Has(work)||Same(work,p.work))&&(!Has(section)||Same(section,p.section))&&(!Has(actor)||Same(actor,p.actor));
      }
      public string Id {get{return Address(work,section,actor);}}
    }
    static string Address(string work,string section="",string actor=""){
      return (work??"")+"\u001f"+(section??"")+"\u001f"+(actor??"");
    }
    readonly TreeView worksTree=new TreeView();
    readonly Dictionary<string,TreeNode> nodes=new Dictionary<string,TreeNode>(StringComparer.OrdinalIgnoreCase);
    Button organize;
    bool buildingTree;
    Branch ActiveBranch {get{return worksTree.SelectedNode==null?new Branch():(Branch)worksTree.SelectedNode.Tag;}}
    static string Searchable(Photo p){
      return p.target+" "+p.reserved+" "+p.used+" "+p.work+" "+p.section+" "+p.actor+" "+p.title+" "+p.variant+" "+p.aliases;
    }
    static string Category(Photo p) {
      return String.Join("  /  ",new[]{p.work,p.section,p.actor}.Where(x=>Has(x)).ToArray());
    }
    static int PhaseOrder(string phase) {
      switch(phase) {
        case "": return 0;
        case "黎明考验":return 1;case "正午考验":return 2;case "黄昏考验":return 3;
        case "午夜考验":return 4;case "白色考验":return 5; default:return 6;
      }
    }
    int WorkOrder(string work) {
      if(work=="待分类")return -1;
      int i=Array.IndexOf(model.works??new string[0],work);
      return i<0?100:i;
    }
    Control CreateDirectoryPane(){
      var pane=Rows(38,0,45);
      pane.BackColor=Color.White;
      pane.Padding=new Padding(6,7,6,6);pane.Margin=new Padding(3,0,5,0);
      pane.Controls.Add(Caption("1   作品与角色",true),0,0);
      worksTree.Dock=DockStyle.Fill;
      worksTree.BackColor=Color.White;worksTree.BorderStyle=BorderStyle.None;
      worksTree.HideSelection=false;worksTree.FullRowSelect=true;worksTree.ShowLines=false;worksTree.ShowPlusMinus=true;
      worksTree.ItemHeight=31;worksTree.Indent=15;worksTree.Font=regular;worksTree.AccessibleName="按作品与角色选择图片";
      worksTree.ShowNodeToolTips=true;
      worksTree.DrawMode=TreeViewDrawMode.OwnerDrawText;
      worksTree.DrawNode+=DrawBranch;
      worksTree.SizeChanged+=delegate{
        if(!buildingTree&&worksTree.SelectedNode!=null&&worksTree.ClientSize.Height>worksTree.ItemHeight)
          worksTree.SelectedNode.EnsureVisible();
      };
      worksTree.AfterSelect+=delegate(object sender,TreeViewEventArgs args){
        if(buildingTree||rendering||args.Node==null)return;
        SelectBranch(args.Node);
      };
      worksTree.NodeMouseClick+=delegate(object sender,TreeNodeMouseClickEventArgs args) {
        if(args.Node!=null&&args.X>args.Node.Bounds.Left&&args.Node!=worksTree.SelectedNode)worksTree.SelectedNode=args.Node;
      };
      pane.Controls.Add(worksTree,0,1);
      organize=Btn("调整所选图片的分类",delegate{EditLabel(null);});
      organize.AutoSize=false;organize.Dock=DockStyle.Fill;
      organize.Padding=new Padding(0);organize.Margin=new Padding(4,5,4,2);
      help.SetToolTip(organize,"修改作品、角色或形态的显示分类，不移动图片，也不改动 GitHub。");
      pane.Controls.Add(organize,0,2);
      return pane;
    }
    void DrawBranch(object sender,DrawTreeNodeEventArgs e) {
      var b=e.Node.Tag as Branch;
      if(b==null){e.DrawDefault=true;return;}
      bool chosen=worksTree.SelectedNode==e.Node;
      int left=Math.Max(0,e.Bounds.X);
      var r=new Rectangle(left,e.Bounds.Y,Math.Max(1,worksTree.ClientSize.Width-left-1),worksTree.ItemHeight-1);
      Color fill=chosen?pale:Color.White;
      if((e.State&TreeNodeStates.Hot)!=0&&!chosen)fill=Color.FromArgb(243,248,247);
      using(var brush=new SolidBrush(fill))e.Graphics.FillRectangle(brush,r);
      if(chosen)using(var brush=new SolidBrush(accent))e.Graphics.FillRectangle(brush,r.X,r.Y,3,r.Height);
      Font f=e.Node.Level==0||chosen?bold:regular;
      var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis;
      int badge=Math.Max(26,TextRenderer.MeasureText(b.count.ToString(),small).Width+4);
      TextRenderer.DrawText(e.Graphics,e.Node.Text,f,new Rectangle(r.Left+4,r.Top,Math.Max(1,r.Width-badge-4),r.Height),chosen?accent:ink,flags);
      TextRenderer.DrawText(e.Graphics,b.count.ToString(),small,new Rectangle(r.Right-badge-2,r.Top,badge,r.Height),chosen?accent:soft,flags|TextFormatFlags.Right);
    }
    TreeNode AddNode(TreeNode parent,string text,string work,string phase,string actor,int n){
      var b=new Branch{work=work,section=phase,actor=actor,count=n};
      var node=new TreeNode(text){Name=b.Id,ToolTipText=text+"   "+n+" 张",Tag=b};
      if(parent==null)worksTree.Nodes.Add(node);else parent.Nodes.Add(node);
      nodes[b.Id]=node;return node;
    }
    void FillDirectory(string fallback=null) {
      var source=model.pictures.Where(p=>Same(p.group,Group)).ToList();
      string key=CurrentFolder.scope??fallback;
      var expanded=new HashSet<string>(nodes.Values.Where(n=>n.IsExpanded).Select(n=>n.Name));
      buildingTree=true;worksTree.BeginUpdate();
      try {
        worksTree.Nodes.Clear();nodes.Clear();
        var all=AddNode(null,"全部作品","","","",source.Count);
        foreach(var work in source.GroupBy(p=>p.work,StringComparer.OrdinalIgnoreCase).OrderBy(a=>WorkOrder(a.Key)).ThenBy(a=>a.Key)){
          var parent=AddNode(null,work.Key,work.Key,"","",work.Count());
          foreach(var section in work.GroupBy(p=>p.section??"",StringComparer.OrdinalIgnoreCase).OrderBy(s=>PhaseOrder(s.Key)).ThenBy(s=>s.Key)){
            var node=Has(section.Key)?AddNode(parent,section.Key,work.Key,section.Key,"",section.Count()):parent;
            foreach(var actor in section.Where(p=>Has(p.actor)).GroupBy(p=>p.actor,StringComparer.OrdinalIgnoreCase).OrderBy(a=>a.Key))
              AddNode(node,actor.Key,work.Key,section.Key,actor.Key,actor.Count());
          }
        }
        TreeNode next=null;
        if(key!=null && !nodes.TryGetValue(key,out next)){
          var parts=key.Split('\u001f');
          if(parts.Length>1)nodes.TryGetValue(Address(parts[0],parts[1]),out next);
          if(next==null)nodes.TryGetValue(Address(parts[0]),out next);
        }
        var focus=PhotoFor(focusPath);
        if(focus!=null && (next==null||!((Branch)next.Tag).Matches(focus)||next==all))
          nodes.TryGetValue(Address(focus.work),out next);
        if(next==null&&source.Count>0)nodes.TryGetValue(Address(source[0].work),out next);
        if(next==null)next=all;
        foreach(string id in expanded)if(nodes.ContainsKey(id)&&Same(((Branch)nodes[id].Tag).work,((Branch)next.Tag).work))nodes[id].Expand();
        for(TreeNode p=next;p!=null;p=p.Parent)p.Expand();
        worksTree.SelectedNode=next;CurrentFolder.scope=next.Name;
        next.EnsureVisible();
      } finally {worksTree.EndUpdate();buildingTree=false;}
      if(worksTree.SelectedNode!=null)worksTree.SelectedNode.EnsureVisible();
      worksTree.Invalidate();
    }
    void SelectBranch(TreeNode node){
      buildingTree=true;
      try{
        var selected=(Branch)node.Tag; CurrentFolder.scope=node.Name;
        foreach(TreeNode root in worksTree.Nodes){
          var branch=(Branch)root.Tag;
          if(root.IsExpanded && !Same(branch.work,selected.work))root.Collapse();
        }
        node.Expand(); node.EnsureVisible();
        rendering=true;
        if(Has(selected.work))findPhoto.Clear();
        focusPath="";
      }finally{rendering=false;buildingTree=false;}
      worksTree.Invalidate();Rebuild(true);
      if(photos.Items.Count==0)SetMessage("没有匹配的图片，可以修改搜索词或改选「全部状态」。");
      else if(!Has(ActiveBranch.work))SetMessage("正在全部作品中查找"+GroupLabel+"。点左侧作品名可以缩小范围。");
      else SetMessage("正在浏览「"+node.Text+"」中的"+GroupLabel+"。点击「全部作品」可跨作品查找。");
    }
    void EditLabel(string outside) {
      bool importing=Has(outside);
      var chosen=Picture;var active=ActiveBranch;
      if(!importing&&chosen==null)return;
      string initialWork=importing?(Has(active.work)?active.work:"待分类"):chosen.work;
      string initialSection=importing?active.section:chosen.section;
      string initialActor=importing?active.actor:chosen.actor;
      using(var d=new Form{Text=importing?"导入并分类":"调整图片分类",Icon=Icon,Font=regular,
          StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,
          MaximizeBox=false,MinimizeBox=false,BackColor=BackColor,ClientSize=new Size(530,importing?478:436)}){
        var body=Rows(34,33,47,32,43,32,43,32,43,0,49);body.Padding=new Padding(18,10,18,12);d.Controls.Add(body);
        body.Controls.Add(Caption(Path.GetFileName(importing?outside:chosen.path),true),0,0);
        body.Controls.Add(Caption("作品 / IP    可选择已有作品，也可直接输入新名称"),0,1);
        var work=new ComboBox{Dock=DockStyle.Fill,DropDownStyle=ComboBoxStyle.DropDown,MaxLength=65,AccessibleName="作品名"};
        var labels=(model.works??new string[0]).Concat(model.pictures.Select(x=>x.work)).Concat(new[]{"待分类"}).Distinct(StringComparer.OrdinalIgnoreCase);
        foreach(var name in labels)work.Items.Add(name);
        work.Text=initialWork;body.Controls.Add(work,0,2);
        body.Controls.Add(Caption("子分类    可留空，例如「黎明考验」"),0,3);
        var section=new ComboBox{Dock=DockStyle.Fill,MaxLength=65,AccessibleName="子分类"};
        body.Controls.Add(section,0,4);
        body.Controls.Add(Caption("角色名    可留空，例如「爱国者」"),0,5);
        var actor=new ComboBox{Dock=DockStyle.Fill,MaxLength=65,AccessibleName="角色名"};
        body.Controls.Add(actor,0,6);
        body.Controls.Add(Caption("形态或部位    可留空，例如「行军姿态」"),0,7);
        var variant=new TextBox{Dock=DockStyle.Fill,MaxLength=65,AccessibleName="形态或部位",Text=importing?"":chosen.variant};
        body.Controls.Add(variant,0,8);
        Action refreshActors=delegate{
          string a=actor.Text;
          actor.Items.Clear();
          foreach(var item in model.pictures.Where(p=>Same(p.work,work.Text.Trim())&&Same(p.section,section.Text.Trim())&&Has(p.actor))
            .Select(p=>p.actor).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x=>x))actor.Items.Add(item);
          actor.Text=a;
        };
        Action refreshSections=delegate{
          section.Items.Clear();section.Text="";actor.Text="";
          foreach(var h in model.pictures.Where(p=>Same(p.work,work.Text.Trim())&&Has(p.section)).Select(p=>p.section)
            .Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x=>PhaseOrder(x)).ThenBy(x=>x))section.Items.Add(h);
          refreshActors();
        };
        work.TextChanged+=delegate{refreshSections();};
        section.TextChanged+=delegate{refreshActors();};
        refreshSections();section.Text=initialSection;refreshActors();actor.Text=initialActor;
        var note=Caption(importing?
          "确认后只复制这张图，并公开上传到 GitHub。原文件保留，已有相同图片时沿用原分类。\r\n导入位置    手动配图\\"+Group:
          "只保存到本机。不会改动图片、角色卡或 GitHub 链接。");
        note.Font=small;if(importing)note.ForeColor=Color.FromArgb(151,79,31);
        body.Controls.Add(note,0,9);
        var row=Strip();row.FlowDirection=FlowDirection.RightToLeft;
        var yes=Btn(importing?"确认公开上传":"保存分类",delegate{
          if(!Has(work.Text.Trim())){MessageBox.Show(d,"请输入作品名，或选「待分类」。");return;}
          d.DialogResult=DialogResult.OK;
        },true);
        var no=Btn("取消",delegate{d.DialogResult=DialogResult.Cancel;});
        row.Controls.Add(yes);row.Controls.Add(no);
        if(!importing&&chosen.custom)row.Controls.Add(Btn("按原目录恢复",delegate{d.DialogResult=DialogResult.Retry;}));
        body.Controls.Add(row,0,10);
        d.CancelButton=no;d.AcceptButton=importing?no:yes;
        var result=d.ShowDialog(this);if(result!=DialogResult.OK&&result!=DialogResult.Retry)return;
        var fields=new Dictionary<string,object>{{"work",work.Text.Trim()},{"section",section.Text.Trim()},{"actor",actor.Text.Trim()},{"variant",variant.Text.Trim()}};
        if(importing){
          fields["path"]=outside;fields["group"]=Group;fields["confirmed"]=true;Request("import",fields);
        }else{
          fields["target"]=chosen.target;fields["pictureOid"]=chosen.oid;fields["reset"]=result==DialogResult.Retry;
          Request("classify",fields);
        }
      }
    }
  }
}
