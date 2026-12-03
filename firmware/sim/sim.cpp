// Arduino hides main(); on the host we provide it.
#include <Arduino.h>
void setup();
void loop();
int main()
{
  setup();
  for (;;)
  {
    loop();
    delay(1); // keep an empty loop() from pegging a core
  }
}
