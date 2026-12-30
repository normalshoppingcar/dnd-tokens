// Launcher for the Windows x64 release. Compile separately from Tray.cs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Shopping Cart's Bestiary")]
[assembly: AssemblyDescription("Windows sync client setup and launcher")]
[assembly: AssemblyVersion("1.3.0.0")]
[assembly: AssemblyFileVersion("1.3.0.0")]

namespace BestiaryLauncher {
  public static class Setup {
    public const string ConfigName = "repository.local.txt";
    const string GitHub = "https://github.com/";
    static readonly Encoding Utf8 = new UTF8Encoding(false, true);

    // These helpers never start the tray or publish anything.
    public static string ParseRepository(string input) {
      string value = (input ?? "").Trim();
      if (value.StartsWith(GitHub, StringComparison.OrdinalIgnoreCase)) {
        value = value.Substring(GitHub.Length);
        if (value.EndsWith("/", StringComparison.Ordinal))
          value = value.Substring(0, value.Length - 1);
      }
      if (!Regex.IsMatch(value, @"\A[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9_.-]{1,100}\z")
          || value.EndsWith(".", StringComparison.Ordinal)
          || value.EndsWith(".git", StringComparison.OrdinalIgnoreCase))
        throw new FormatException("请输入自己的 GitHub 用户名/仓库名或仓库的 HTTPS 地址。\r\nEnter your GitHub OWNER/REPO or its HTTPS repository URL.");
      return value;
    }
    public static string CreateSettings(string appDirectory, string input) {
      string repo = ParseRepository(input);
      string path = Path.Combine(appDirectory, ConfigName);
      byte[] data = Utf8.GetBytes(repo + "\r\n");
      using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
        file.Write(data, 0, data.Length);
        file.Flush(true);
      }
      return repo;
    }
    public static string ReadSettings(string appDirectory) {
      var file = new FileInfo(Path.Combine(appDirectory, ConfigName));
      if (!file.Exists) return null;
      if (file.Length > 1024 || (file.Attributes & FileAttributes.ReparsePoint) != 0)
        throw new InvalidDataException("请检查 repository.local.txt。\r\nCheck repository.local.txt.");
      string value = Utf8.GetString(File.ReadAllBytes(file.FullName)).TrimStart('\uFEFF').Trim();
      if (value != ParseRepository(value))
        throw new FormatException("配置文件中请仅填写 用户名/仓库名。\r\nUse OWNER/REPO only in repository.local.txt.");
      return value;
    }
    public static void PrepareWorkspace(string root) {
      foreach (string relative in new [] {
          @"敌人数据\自创敌人\tokens\Tokens", @"敌人数据\自创敌人\tokens\Portraits", "自创NPC" }) {
        string directory = root;
        foreach (string part in relative.Split('\\')) {
          directory = Path.Combine(directory, part);
          var info = Directory.CreateDirectory(directory);
          if ((info.Attributes & FileAttributes.ReparsePoint) != 0)
            throw new IOException("请使用实际资料目录。\r\nThe library must use ordinary folders, not directory links.");
        }
      }
    }

    static string LocalPath(string raw) {
      try {
        string path = raw.Trim().Trim('"');
        if (!Regex.IsMatch(path, @"\A[A-Za-z]:[\\/]")) return null;
        path = Path.GetFullPath(path);
        var drive = new DriveInfo(Path.GetPathRoot(path));
        if (drive.DriveType != DriveType.Fixed && drive.DriveType != DriveType.Removable) return null;
        return path;
      } catch { return null; }
    }
    static bool HasManager(string git, string searchPath) {
      var info = new ProcessStartInfo(git, "credential-manager --version") {
        UseShellExecute=false, CreateNoWindow=true, WindowStyle=ProcessWindowStyle.Hidden,
        WorkingDirectory=Path.GetDirectoryName(git),
        RedirectStandardOutput=true, RedirectStandardError=true
      };
      info.EnvironmentVariables["PATH"] = searchPath;
      info.EnvironmentVariables["GCM_INTERACTIVE"] = "Never";
      info.EnvironmentVariables["GIT_TERMINAL_PROMPT"] = "0";
      info.EnvironmentVariables["GIT_CONFIG_NOSYSTEM"] = "1";
      info.EnvironmentVariables["GIT_CONFIG_GLOBAL"] = "NUL";
      foreach (var key in new [] {"GIT_EXEC_PATH","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_DIR","GIT_WORK_TREE"})
        info.EnvironmentVariables.Remove(key);
      try {
        using (var child = Process.Start(info)) {
          child.BeginOutputReadLine();
          child.BeginErrorReadLine();
          if (!child.WaitForExit(5000)) { child.Kill(); return false; }
          return child.ExitCode == 0;
        }
      } catch { return false; }
    }
    public static string FindGit() {
      var folders = new List<string>();
      var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      foreach (var dir in new [] {
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Git\cmd"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Git\cmd")
      }) {
        string absolute = LocalPath(dir);
        if (absolute != null && visited.Add(absolute)) folders.Add(absolute);
      }
      foreach (string item in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
        string absolute = LocalPath(item);
        if (absolute != null && visited.Add(absolute)) folders.Add(absolute);
      }
      string searchPath = String.Join(";", folders.ToArray());
      foreach (var folder in folders) {
        string git = Path.Combine(folder, "git.exe");
        if (File.Exists(git) && HasManager(git, searchPath)) return git;
      }
      return null;
    }
  }

  sealed class Welcome : Form {
    const string ForkUrl = "https://github.com/normalshoppingcar/dnd-tokens/fork";
    const string GitUrl = "https://git-scm.com/download/win";
    readonly Color ink = Color.FromArgb(45,35,30);
    readonly Color red = Color.FromArgb(125,36,31);
    readonly Color paper = Color.FromArgb(255,252,245);
    readonly TextBox repo = new TextBox();
    readonly CheckBox consent = new CheckBox();
    readonly Button start = new Button();
    readonly Label hint;
    readonly Label gitStatus;
    readonly bool configured;
    public string Target {get;private set;}
    public string Git {get;private set;}

    Label Line(string text, int x, int y, int width, int height, float size, bool bold) {
      var l = new Label { Text = text, AutoSize = false, TextAlign=ContentAlignment.MiddleLeft,
        BackColor=paper, ForeColor=ink, Font=new Font(Font.FontFamily,size,bold?FontStyle.Bold:FontStyle.Regular),
        UseMnemonic=false };
      l.SetBounds(x,y,width,height);
      Controls.Add(l);
      return l;
    }
    void Link(string text, string url, int y) {
      var link = new LinkLabel { Text=text, LinkColor=red, ActiveLinkColor=ink,
        TextAlign=ContentAlignment.MiddleRight, AutoSize=false };
      link.SetBounds(453,y,172,27);
      link.LinkClicked += delegate {
        try { Process.Start(new ProcessStartInfo(url){UseShellExecute=true}); }
        catch { MessageBox.Show(this,url,Text); }
      };
      Controls.Add(link);
    }
    void RefreshStatus() {
      bool ready = Git != null;
      gitStatus.Text = ready ? "已检测到 Git 和凭据管理器  /  Git and GCM found" :
        "请安装后重新检测  /  Install Git with GCM, then check again";
      gitStatus.ForeColor = ready ? Color.FromArgb(18,105,78) : red;
      start.Text = ready ? "开始同步  /  Start sync" : "重新检测  /  Check Git";
      string parsed = null;
      try { parsed = Setup.ParseRepository(repo.Text); } catch (FormatException) {}
      if (String.Equals(parsed,"normalshoppingcar/dnd-tokens",StringComparison.OrdinalIgnoreCase) && !configured) {
        hint.Text = "请先 Fork，并填写自己的副本。  /  Enter your own fork, not the upstream project.";
        parsed = null;
      } else if (parsed == null) {
        hint.Text = "用户名/仓库名  /  OWNER/REPO  ·  https://github.com/OWNER/REPO";
      } else {
        hint.Text = "发布到  /  Publish to   github.com/" + parsed;
      }
      Target = parsed;
      start.Enabled = !ready || (parsed!=null && (configured || consent.Checked));
    }
    public Welcome(string existing, string git) {
      configured = existing != null;
      Git = git;
      SuspendLayout();
      AutoScaleDimensions=new SizeF(96,96);
      AutoScaleMode=AutoScaleMode.Dpi;
      Text = "Shopping Cart's Bestiary  ·  同步设置 / Setup";
      Font = new Font("Microsoft YaHei UI",9.25F);
      StartPosition=FormStartPosition.CenterScreen;
      FormBorderStyle=FormBorderStyle.FixedDialog;
      MaximizeBox=false;
      MinimizeBox=false;
      ClientSize=new Size(652,538);
      BackColor=paper;
      ForeColor=ink;
      try { Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch {}
      var title=Line("   Shopping Cart's Bestiary",0,0,652,62,17,true);
      title.BackColor=red;
      title.ForeColor=paper;
      Line("1   将图鉴 Fork 到个人账号  /  Fork to your GitHub account",26,76,425,27,9.5f,true);
      Link("创建副本  /  Fork on GitHub",ForkUrl,76);
      Line("2   安装 Git for Windows 和 Git Credential Manager",26,112,425,27,9.5f,true);
      Link("下载 Git  /  Get Git",GitUrl,112);
      gitStatus=Line("",48,138,577,23,9,false);
      Line("3   你的仓库  /  Your fork",26,172,598,25,9.5f,true);
      Line("仅填自己的仓库，切勿输入密码或令牌。  /  Never enter a password or token.",48,197,580,23,9,false);
      repo.Text = existing ?? "";
      repo.ReadOnly=configured;
      repo.MaxLength=180;
      repo.Font = new Font("Segoe UI",11);
      repo.SetBounds(48,226,575,30);
      repo.AccessibleName="你的仓库 / Your fork";
      Controls.Add(repo);
      hint=Line("",48,257,579,24,9,false);
      hint.AutoEllipsis=true;
      hint.ForeColor=red;
      var watched=Line("  敌人数据\\自创敌人    ·    敌人数据\\自创敌人\\tokens    ·    自创NPC",26,294,598,32,9.5f,true);
      watched.BackColor=Color.FromArgb(245,232,211);
      consent.SetBounds(26,334,600,59);
      consent.Text="我了解这些目录中的有效角色卡和图片会公开上传，包括未配对的图片。\r\nI understand eligible cards and images in these folders will be public, even unpaired images.";
      consent.AutoSize=false;
      consent.Checked=configured;
      consent.Enabled=!configured;
      Controls.Add(consent);
      Line("首次登录可右键托盘图标，选择「重新登录 GitHub…」。\r\nTo sign in, right-click the tray icon and choose 重新登录 GitHub….",26,398,600,49,9,false);
      var cancel=new Button { Text="取消  /  Cancel", DialogResult=DialogResult.Cancel, FlatStyle=FlatStyle.Flat };
      cancel.SetBounds(279,473,132,40);
      cancel.FlatAppearance.BorderColor=Color.FromArgb(192,168,137);
      Controls.Add(cancel);
      start.FlatStyle=FlatStyle.Flat;
      start.FlatAppearance.BorderSize=0;
      start.SetBounds(423,473,200,40);
      start.BackColor=red;
      start.ForeColor=paper;
      start.Font=new Font(Font,FontStyle.Bold);
      Controls.Add(start);
      CancelButton=cancel;
      AcceptButton=start;
      repo.TextChanged+=delegate{RefreshStatus();};
      consent.CheckedChanged+=delegate{RefreshStatus();};
      start.Click+=delegate {
        if (Git == null) {
          UseWaitCursor=true;
          try { Git = Setup.FindGit(); }
          finally { UseWaitCursor=false; }
          RefreshStatus();
          return;
        }
        if (Target != null && (configured || consent.Checked)) DialogResult=DialogResult.OK;
      };
      RefreshStatus();
      ResumeLayout(true);
    }
  }

  static class Program {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [STAThread] static void Main(string[] args) {
      if (args.Length != 0) return;
      SetProcessDPIAware();
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      try {
        string root=AppDomain.CurrentDomain.BaseDirectory;
        string folder=Path.Combine(root,"插件","OBR资料库同步");
        string exe=Path.Combine(folder,"资料库同步.exe");
        string app=Path.Combine(folder,"程序");
        foreach (var file in new [] {exe,Path.Combine(app,"watch.mjs"),Path.Combine(app,"runtime","node.exe"),
                       Path.Combine(app,"token-rules.json"),Path.Combine(app,"repository.mjs")})
          if (!File.Exists(file)) throw new FileNotFoundException(
            "请将整个 ZIP 解压到可写的新文件夹，并保留目录结构。\r\nExtract the entire ZIP to a new writable folder before running Start.exe.");
        string existing = Setup.ReadSettings(folder);
        string git = Setup.FindGit();
        string wanted = existing;
        if (existing == null || git == null) {
          using (var window=new Welcome(existing,git)) {
            if (window.ShowDialog()!=DialogResult.OK) return;
            wanted=window.Target;
            git=window.Git;
          }
        }
        Setup.PrepareWorkspace(root);
        if (existing == null) Setup.CreateSettings(folder,wanted);
        if (Setup.ReadSettings(folder)!=wanted)
          throw new IOException("配置已更改，请重新启动。\r\nSettings changed. Please restart.");
        var launch=new ProcessStartInfo(exe){WorkingDirectory=folder, UseShellExecute=false};
        launch.EnvironmentVariables["PATH"] = Path.GetDirectoryName(git)+";"+Environment.GetEnvironmentVariable("PATH");
        Process.Start(launch);
      } catch(Exception ex) {
        MessageBox.Show(ex.Message, "Shopping Cart's Bestiary", MessageBoxButtons.OK, MessageBoxIcon.Warning);
      }
    }
  }
}
