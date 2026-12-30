using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Diagnostics;
using System.Threading;
using System.Text;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Text.RegularExpressions;

[assembly: AssemblyTitle("OBR 自创资料库同步")]
[assembly: AssemblyDescription("Shopping Cart's Bestiary - 同步自创敌人与 NPC")]
[assembly: AssemblyVersion("1.3.0.0")]
namespace OBRLibrary {
  static class Program {
    internal static string Repository, Profile;
    static void ReadSettings() {
      var folder = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
      var path = Path.Combine(folder.FullName, "repository.local.txt");
      if (folder.Name != "OBR资料库同步" || folder.Parent == null || folder.Parent.Name != "插件")
        throw new Exception("请先把 client 复制为资料目录下的 插件\\OBR资料库同步。");
      if (!File.Exists(path)) throw new Exception("请先按 README.md 配置 repository.local.txt。");
      Repository = File.ReadAllText(path, Encoding.UTF8).Trim();
      if (!Regex.IsMatch(Repository, @"^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?/[a-zA-Z0-9_.-]{1,100}$") ||
          Regex.IsMatch(Repository, @"/\.{1,2}$|\.git$|\.$",RegexOptions.IgnoreCase))
        throw new Exception("repository.local.txt 应只包含 GitHub 用户名/仓库名，不含网址、.git 后缀或凭据。");
      Profile = Repository.Replace('/','~').ToLowerInvariant();
    }
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    internal static Icon Badge(Color dot) {
      using (var bm = new Bitmap(64,64)) {
        using (var g = Graphics.FromImage(bm)) {
          g.Clear(Color.Transparent);
          g.SmoothingMode = SmoothingMode.AntiAlias;
          using (var fill = new SolidBrush(Color.FromArgb(25,57,72))) g.FillEllipse(fill,1,1,61,61);
          using (var p = new Pen(Color.FromArgb(230,248,243),4)) {
            p.StartCap = p.EndCap = LineCap.Round;
            g.DrawLines(p, new [] { new Point(14,19),new Point(22,19),new Point(31,23),new Point(40,19),new Point(48,19),new Point(48,40),new Point(40,40),new Point(31,44),new Point(22,40),new Point(14,40),new Point(14,19) });
            g.DrawLine(p,31,24,31,43);
          }
          g.FillEllipse(Brushes.White,38,38,26,26);
          using(var brush = new SolidBrush(dot)) g.FillEllipse(brush,41,41,20,20);
        }
        var handle=bm.GetHicon();
        try { using(var temp = Icon.FromHandle(handle)) return (Icon)temp.Clone(); }
        finally { DestroyIcon(handle); }
      }
    }
    [STAThread] static void Main(string[] args) {
      SetProcessDPIAware();
      if (args.Length==1 && args[0]=="--make-icon") {
        using (var icon=Badge(Color.FromArgb(0,177,121)))
        using (var stream=File.Create(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"book.ico"))) icon.Save(stream);
        return;
      }
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      try { ReadSettings(); }
      catch (Exception e) { MessageBox.Show(e.Message,"OBR 资料库",MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
      bool first;
      using (var single=new Mutex(true,@"Local\OBRLibrary-"+Profile,out first))
      using (var show=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\OBRLibraryShow-"+Profile))
      using (var match=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\OBRLibraryPair-"+Profile)) {
        bool pair=args.Length==1 && args[0]=="--pair";
        if (!first) { (pair?match:show).Set(); return; }
        if(pair)match.Set();
        try { using (var client=new Tray(show,match)) Application.Run(client); }
        catch (Exception e) { MessageBox.Show("启动失败\r\n"+e.Message,"OBR 资料库",MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        finally { single.ReleaseMutex(); }
      }
    }
  }
  sealed class Tray : ApplicationContext {
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
    readonly string app=AppDomain.CurrentDomain.BaseDirectory;
    readonly string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShoppingCartBestiary",Program.Profile);
    readonly string home;
    readonly string repo="https://github.com/"+Program.Repository;
    readonly NotifyIcon tray=new NotifyIcon();
    readonly ContextMenuStrip menu=new ContextMenuStrip();
    readonly Control ui=new Control();
    readonly EventWaitHandle show;
    readonly System.Windows.Forms.Timer events=new System.Windows.Forms.Timer();
    readonly Icon good=Program.Badge(Color.FromArgb(0,181,122));
    readonly Icon wait=Program.Badge(Color.FromArgb(62,151,245));
    readonly Icon warning=Program.Badge(Color.FromArgb(244,160,35));
    readonly Icon stop=Program.Badge(Color.FromArgb(158,163,169));
    readonly Icon error=Program.Badge(Color.FromArgb(216,69,68));
    Process worker;
    bool paused=false,quitting=false,announced=false;
    string current="",kind="",lastProblem="";
    ToolStripMenuItem pauseItem,checkItem;
    Form panel;
    PairingForm pairing;
    RichTextBox details;
    Label heading;
    Button syncButton,pauseButton;
    public Tray(EventWaitHandle view,EventWaitHandle match) {
      show=view;
      home=Path.GetFullPath(Path.Combine(app,"..",".."));
      Directory.CreateDirectory(data);
      IntPtr handle=ui.Handle;
      menu.Font=new Font("Microsoft YaHei UI",9F);
      var title=Add("查看同步状态",OpenPanel);
      title.Font=new Font(menu.Font,FontStyle.Bold);
      Add("手动配图…",OpenPairing);
      checkItem=Add("立即核对并同步",delegate{Send("sync");});
      pauseItem=Add("暂停自动同步",Toggle);
      menu.Items.Add(new ToolStripSeparator());
      Add("自创敌人",delegate{Open(Path.Combine(home,"敌人数据","自创敌人"));});
      Add("自创 NPC",delegate{Open(Path.Combine(home,"自创NPC"));});
      Add("打开 Token 文件夹",delegate{Open(Path.Combine(home,"敌人数据","自创敌人","tokens"));});
      Add("图床链接",delegate{Open(Path.Combine(data,"图床链接.txt"));});
      Add("头像回填备份",delegate{
        var folder=Path.Combine(data,"头像回填备份");
        if (Directory.Exists(folder))Open(folder);
        else MessageBox.Show("目前还没有回填记录。第一次自动填写头像时会保留原始 JSON。","OBR 资料库");
      });
      Add("打开 GitHub 资料库",delegate{Open(repo);});
      Add("查看同步记录",delegate{Open(Path.Combine(data,"同步记录.txt"));});
      Add("使用说明",delegate{Open(Path.Combine(app,"使用说明.txt"));});
      Add("重新登录 GitHub…",Login);
      menu.Items.Add(new ToolStripSeparator());
      Add("退出同步",delegate{ExitThread();});
      tray.Icon=wait; tray.ContextMenuStrip=menu;tray.Text="OBR 资料库 · 启动中";
      tray.DoubleClick+=delegate{OpenPanel();};
      tray.BalloonTipClicked+=delegate{OpenPanel();};
      tray.Visible=true;
      events.Interval=450;
      bool firstOpen=true;
      events.Tick+=delegate{
        bool requested=show.WaitOne(0);
        if(firstOpen || requested){ firstOpen=false;OpenPanel(); }
        if(match.WaitOne(0))OpenPairing();
      };
      events.Start();
      Start();
    }
    ToolStripMenuItem Add(string text,Action click) {
      var item=new ToolStripMenuItem(text);
      item.Click+=delegate{click();};menu.Items.Add(item);return item;
    }
    void Open(string target) {
      try { Process.Start(new ProcessStartInfo(target){UseShellExecute=true}); }
      catch(Exception e) { MessageBox.Show(e.Message,"OBR 资料库"); }
    }
    void Dispatch(Action action) {
      if (quitting||ui.IsDisposed) return;
      try { ui.BeginInvoke(action); } catch (InvalidOperationException) {}
    }
    static string GitPath() {
      var standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"Git","cmd","git.exe");
      var personal = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Git","cmd","git.exe");
      if (File.Exists(standard)) return standard;
      if (File.Exists(personal)) return personal;
      foreach (var part in (Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator)) {
        var folder = part.Trim().Trim('"');
        if (!Regex.IsMatch(folder, @"^[a-zA-Z]:[\\/]") || folder.IndexOfAny(Path.GetInvalidPathChars())!=-1) continue;
        var candidate = Path.Combine(folder, "git.exe");
        if (File.Exists(candidate)) return candidate;
      }
      throw new FileNotFoundException("请先安装 Git for Windows 和 Git Credential Manager。");
    }
    void Login() {
      try {
        var git=GitPath();
        var p=new Process();
        p.StartInfo=new ProcessStartInfo(git,"credential-manager github login --username "+Program.Repository.Split('/')[0]+" --browser --force") {
          UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
        };
        p.EnableRaisingEvents=true;
        p.Exited+=delegate{Dispatch(delegate{
          if (p.ExitCode==0) {
            if(!paused)Send("sync");
            tray.ShowBalloonTip(5000,"OBR 资料库","GitHub 已登录。",ToolTipIcon.Info);
          } else tray.ShowBalloonTip(5000,"OBR 资料库","没有完成 GitHub 登录。",ToolTipIcon.Warning);
          p.Dispose();
        });};
        p.Start();
      } catch (Exception e) { MessageBox.Show(e.Message,"GitHub 登录"); }
    }
    void Start() {
      try {
        string script=Path.Combine(app,"程序","watch.mjs");
        if (!File.Exists(script)) throw new FileNotFoundException("找不到程序文件。请保留完整的同步程序目录。");
        string node=Path.Combine(app,"程序","runtime","node.exe");
        if(!File.Exists(node))node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe");
        if(!File.Exists(node))node="node.exe";
        var p=new Process();
        p.StartInfo=new ProcessStartInfo(node,"\""+script+"\" --watch "+Program.Repository) {
          WorkingDirectory=app,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
          RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
          StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        p.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        p.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
        p.EnableRaisingEvents=true;
        p.OutputDataReceived+=delegate(object o, DataReceivedEventArgs e) {
          var s=e.Data;
          if (String.IsNullOrEmpty(s))return;
          var t=s.IndexOf('\t'); if(t<1)return;
          Dispatch(delegate { if (worker==p) Status(s.Substring(0,t),s.Substring(t+1)); });
        };
        p.ErrorDataReceived+=delegate(object o, DataReceivedEventArgs e) {
          if(String.IsNullOrWhiteSpace(e.Data))return;
          try{File.AppendAllText(Path.Combine(data,"程序异常.txt"),DateTime.Now.ToString("s")+"  "+e.Data+Environment.NewLine, Encoding.UTF8);}catch{}
        };
        p.Exited+=delegate{Dispatch(delegate{ if (!quitting && p==worker)
          Status("error","同步程序意外停止。点击「立即核对并同步」重试。");});};
        p.Start();worker=p;p.BeginOutputReadLine();p.BeginErrorReadLine();
      } catch(Exception ex) { Status("error","无法启动，请检查 Node.js。"+ex.Message); }
    }
    void Send(string op) {
      try {
        if(worker==null || worker.HasExited) { Start(); if(worker==null || worker.HasExited)return; }
        worker.StandardInput.WriteLine(op);worker.StandardInput.Flush();
      } catch(Exception e){Status("error","命令未送达。"+e.Message);}
    }
    void Toggle(){Send(paused?"resume":"pause");}
    void Status(string type,string message) {
      if(type=="pair"){
        if(pairing!=null && !pairing.IsDisposed)pairing.Receive(message);
        return;
      }
      if(pairing!=null && !pairing.IsDisposed)pairing.Status(type,message);
      kind=type; current=message;
      paused=kind=="pause";checkItem.Enabled=!paused && kind!="work";
      pauseItem.Text=paused?"恢复自动同步":"暂停自动同步";
      tray.Icon=kind=="ok"?good:kind=="warning"?warning:kind=="error"?error:paused?stop:wait;
      var tip="OBR 资料库 · "+current;tray.Text=tip.Length>61 ? tip.Substring(0,60)+"…" : tip;
      if (kind=="error"||kind=="warning") {
        if(lastProblem!=message)tray.ShowBalloonTip(6500,"OBR 资料库 · 请核对",message,ToolTipIcon.Warning);
        lastProblem=message;
      } else if(kind=="ok") {
        if(!announced || message.StartsWith("已") || lastProblem.Length!=0)
          tray.ShowBalloonTip(4200,"OBR 资料库",message,ToolTipIcon.Info);
        lastProblem=""; announced=true;
      }
      RefreshPanel();
    }
    void RefreshPanel() {
      if (panel==null || panel.IsDisposed)return;
      heading.Text=paused?"已暂停":kind=="ok"?"正在监听":kind=="warning"?"有卡片需要核对":kind=="error"?"同步遇到问题":"正在检查";
      heading.ForeColor=(kind=="error"||kind=="warning")?Color.FromArgb(157,77,27):Color.FromArgb(15,92,85);
      try { details.Text=File.ReadAllText(Path.Combine(data,"当前状态.txt"),Encoding.UTF8); }
      catch { details.Text=current; }
      if(kind=="error"&&!details.Text.Contains(current)) details.Text=current+"\r\n\r\n"+details.Text;
      pauseButton.Text=pauseItem.Text;
      syncButton.Enabled=checkItem.Enabled;
    }
    Button ActionButton(string name,Action run,bool main) {
      var b=new Button();
      b.AutoSize=true;b.Text=name;b.Padding=new Padding(10,5,10,5);
      b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderColor=Color.FromArgb(195,212,212);
      b.BackColor=main?Color.FromArgb(23,100,92):Color.White;
      b.ForeColor=main?Color.White:Color.FromArgb(42,63,68);
      b.Click+=delegate {run();};return b;
    }
    void PresentPanel() {
      if(panel.WindowState==FormWindowState.Minimized)panel.WindowState=FormWindowState.Normal;
      RefreshPanel();
      panel.Show();
      // A hidden STARTUPINFO from a launcher can swallow the first WinForms Show.
      if(!IsWindowVisible(panel.Handle))ShowWindow(panel.Handle,1);
      panel.BringToFront();
      panel.Activate();
    }
    void OpenPairing() {
      if(pairing==null || pairing.IsDisposed) {
        pairing=new PairingForm(Path.Combine(home,"敌人数据","自创敌人","tokens"),good,Send);
      }
      if(pairing.WindowState==FormWindowState.Minimized)pairing.WindowState=FormWindowState.Normal;
      pairing.Show();pairing.BringToFront();pairing.Activate();
    }
    void OpenPanel() {
      if(panel!=null && !panel.IsDisposed){
        PresentPanel();return;
      }
      panel=new Form{Text="OBR 资料库同步  ·  自创敌人与 NPC",Icon=good,Font=new Font("Microsoft YaHei UI",10F),
        BackColor=Color.FromArgb(243,247,246),StartPosition=FormStartPosition.CenterScreen,
        AutoScaleMode=AutoScaleMode.Dpi,MinimumSize=new Size(630,465),ClientSize=new Size(828,536)};
      var body=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=4,Padding=new Padding(20,12,20,12)};
      body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      body.RowStyles.Add(new RowStyle(SizeType.AutoSize));body.RowStyles.Add(new RowStyle(SizeType.Percent,100));
      body.RowStyles.Add(new RowStyle(SizeType.AutoSize));body.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      heading=new Label{AutoSize=true,Padding=new Padding(0,2,0,12),Font=new Font("Microsoft YaHei UI",17F,FontStyle.Bold)};
      var bar=new TableLayoutPanel{Dock=DockStyle.Fill,AutoSize=true,ColumnCount=2,RowCount=1,Margin=Padding.Empty};
      bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));bar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
      bar.Controls.Add(heading,0,0);
      var pair=ActionButton("手动配图",OpenPairing,true);pair.Anchor=AnchorStyles.Right;
      bar.Controls.Add(pair,1,0);
      body.Controls.Add(bar,0,0);
      var inset=new Panel{Padding=new Padding(14),Dock=DockStyle.Fill,BackColor=Color.White};
      details=new RichTextBox{ReadOnly=true,BorderStyle=BorderStyle.None,BackColor=Color.White,DetectUrls=false,
        Font=new Font("Microsoft YaHei UI",10F),ForeColor=Color.FromArgb(33,56,65),Dock=DockStyle.Fill,ScrollBars=RichTextBoxScrollBars.Vertical};
      inset.Controls.Add(details);body.Controls.Add(inset,0,1);
      var actions=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Fill,Padding=new Padding(0,9,0,5)};
      syncButton=ActionButton("立即核对并同步",delegate{Send("sync");},true);actions.Controls.Add(syncButton);
      pauseButton=ActionButton("暂停自动同步",Toggle,false);actions.Controls.Add(pauseButton);
      actions.Controls.Add(ActionButton("Token 文件夹",delegate{Open(Path.Combine(home,"敌人数据","自创敌人","tokens"));},false));
      actions.Controls.Add(ActionButton("图床链接",delegate{Open(Path.Combine(data,"图床链接.txt"));},false));
      actions.Controls.Add(ActionButton("同步记录",delegate{Open(Path.Combine(data,"同步记录.txt"));},false));
      actions.Controls.Add(ActionButton("打开 GitHub",delegate{Open(repo);},false));
      body.Controls.Add(actions,0,2);
      body.Controls.Add(new Label{AutoSize=true,ForeColor=Color.FromArgb(85,102,112),
        Text="关闭此窗口会继续监听。要停止同步，请右键单击托盘图标，选择「退出同步」。"},0,3);
      panel.Controls.Add(body);PresentPanel();
    }
    protected override void ExitThreadCore() {
      if (quitting)return;
      quitting=true;events.Stop();events.Dispose();tray.Visible=false;
      if(pairing!=null && !pairing.IsDisposed)pairing.Close();
      if(panel!=null && !panel.IsDisposed)panel.Close();
      try {
        if (worker!=null&&!worker.HasExited) {
          worker.StandardInput.WriteLine("quit");worker.StandardInput.Close();
          worker.WaitForExit(1500);
        }
      } catch {}
      if(worker!=null)worker.Dispose();
      tray.Dispose();menu.Dispose();ui.Dispose();
      good.Dispose();wait.Dispose();warning.Dispose();stop.Dispose();error.Dispose();
      base.ExitThreadCore();
    }
  }
}
