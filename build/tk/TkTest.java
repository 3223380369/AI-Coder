import com.codeagent.local.TextKit;
public class TkTest {
  public static void main(String[] a) {
    String[][] cs = {
      {"缓存 /no_think 是一种把结果存在内存里的做法。", "缓存 是一种把结果存在内存里的做法。"},
      {"no_think 是标记名。", "是标记名。"},
      {"结论：默认关掉。\n\n```python\nflag = \"/no_think\"\n```\n完", "结论：默认关掉。\n\n```python\nflag = \"/no_think\"\n```\n完"},
      {"没有标记的正常答案。", "没有标记的正常答案。"},
      {"`no_think` 是一种框架的说法。", "是一种框架的说法。"},
      {"<" + "think>\n想想\n<" + "/think>答案在这里", "答案在这里"}
    };
    int p=0,f=0;
    for (String[] c : cs) {
      String got = TextKit.cleanModelOutput(c[0]);
      boolean ok = got.equals(c[1]);
      if (ok) p++; else f++;
      System.out.println((ok?"PASS":"FAIL") + " | " + c[0].replace("\n","~") + " => " + got.replace("\n","~"));
    }
    System.out.println("PASS="+p+" FAIL="+f);
  }
}
